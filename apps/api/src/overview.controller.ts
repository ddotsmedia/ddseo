import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { INDEXABILITY_BLOCKER_IDS } from "@ddseo/audit-rules";
import { bofuGaps } from "@ddseo/shared";
import type pg from "pg";
import { failStaleRuns } from "./stale.js";
import { AuthGuard, PG_POOL, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WINDOW_DAYS = 28;
/** AI-readiness checks shown as pass/fail (no composite score). Pass is only reported once a crawl has completed. */
const AI_READINESS = ["ai-bot-meta-noindex", "robots-txt-error", "schema-json-invalid", "schema-organization-missing", "main-text-missing", "extract-question-headings-missing", "summary-block-missing", "product-schema-incomplete"];

/** Overview numbers. Every block carries its info class; a block with no data is null, never zero. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class OverviewController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("projects/:projectId/overview")
  async overview(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, (db) => this.build(db, projectId), this.pool);
  }

  /** Original-value inventory from the latest completed crawl: pages that show data, examples (case studies, portfolio, testimonials), named authors and dates. Evidence-linked URL lists; no score. */
  @Get("projects/:projectId/proof-inventory")
  async proof(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, (db) => this.proofInventory(db, projectId), this.pool);
  }

  private async proofInventory(db: Db, projectId: string) {
    if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
    const run = (await db.query("SELECT id, finished_at FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
    if (!run) return { info_class: "observed", run: null, pages: null, buckets: null };
    const pages = (await db.query<{ url: string; sig: Record<string, unknown> | null }>("SELECT url, page_signals AS sig FROM crawl_pages WHERE crawl_run_id = $1 AND fetch_status = 'ok' AND coalesce(content_type, 'text/html') LIKE 'text/html%' ORDER BY url LIMIT 5000", [run.id])).rows;
    const EXAMPLE = /[/](case-stud|portfolio|testimonial|success-stor|our-work|projects?|clients?|reviews?)/i;
    const bucket = (test: (r: { url: string; sig: Record<string, unknown> }) => boolean) => { const hit = pages.filter((r) => test({ url: r.url, sig: r.sig ?? {} })).map((r) => r.url); return { count: hit.length, urls: hit.slice(0, 25) }; };
    return {
      info_class: "observed", run: { id: run.id, finishedAt: run.finished_at }, pages: pages.length,
      buckets: {
        data: bucket((r) => Number(r.sig.tables ?? 0) > 0),
        examples: bucket((r) => EXAMPLE.test(new URL(r.url).pathname)),
        authors: bucket((r) => r.sig.authorSignal === true),
        dated: bucket((r) => typeof r.sig.timeDatetime === "string"),
      },
    };
  }

  /** The three questions strip: each answer links to its evidence; there is no combined score. null = unknown (no data), never 0. */
  @Get("projects/:projectId/three-questions")
  async three(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const inv = await this.proofInventory(db, projectId);
      const cite = (await db.query<{ n: number; c: number }>("SELECT count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->'citedDomains' ? (SELECT regexp_replace(lower(split_part(split_part(root_url, '://', 2), '/', 1)), '^www[.]', '') FROM projects WHERE id = $1))::int c FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at > now() - interval '28 days'", [projectId])).rows[0]!;
      const crawled = !!inv.run;
      const pagesFor = async (rule: string) => (await db.query<{ n: number }>("SELECT count(DISTINCT fu.url)::int n FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.rule_id = $2 AND f.state IN ('open','in_action')", [projectId, rule])).rows[0]!.n;
      const ranks = (await db.query<{ kw: string; rank: number | null }>("SELECT DISTINCT ON (subject_id) subject_id AS kw, (value->>'rank')::int AS rank FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      return {
        citedByAi: { info_class: "observed", href: "/geo", answers: cite.n || null, citationRate: cite.n ? cite.c / cite.n : null },
        contentMatchesIntent: { info_class: "observed", href: "/site-health", ctaMissingPages: crawled ? await pagesFor("sxo-cta-missing") : null, contactRouteMissingPages: crawled ? await pagesFor("sxo-contact-route-missing") : null, bofuGaps: ranks.length ? bofuGaps(ranks.map((r) => ({ keyword: r.kw, checked: true, ownRank: r.rank }))).length : null },
        proofWeShow: { info_class: "observed", href: "/proof", pages: inv.pages, data: inv.buckets?.data.count ?? null, examples: inv.buckets?.examples.count ?? null, authors: inv.buckets?.authors.count ?? null },
      };
    }, this.pool);
  }

  private async build(db: Db, projectId: string) {
    const project = (await db.query("SELECT id, name, root_url, is_demo FROM projects WHERE id = $1", [projectId])).rows[0];
    if (!project) throw new NotFoundException("project not found");

    await failStaleRuns(db, projectId);
    const lastCrawl = (await db.query(
      "SELECT id, pages_crawled, finished_at FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0] ?? null;

    // Severity = distinct affected pages (a page hit by several rules counts once); rule count is secondary. Findings without page lists add rules only.
    const sev = (await db.query<{ severity: string; rules: number; pages: number }>(
      `SELECT f.severity, count(DISTINCT f.id)::int AS rules, count(DISTINCT fu.url)::int AS pages
         FROM findings f LEFT JOIN finding_urls fu ON fu.finding_id = f.id
        WHERE f.project_id = $1 AND f.state IN ('open','in_action') GROUP BY f.severity`, [projectId])).rows;
    const findings = { info_class: "observed", basis: "affected_pages", bySeverity: Object.fromEntries(sev.map((r) => [r.severity, r.pages])), rulesBySeverity: Object.fromEntries(sev.map((r) => [r.severity, r.rules])) };

    // GSC: one row per day, so sums over the window are not double-counted. No ok days = null (missing, not zero).
    const gsc = (await db.query<{ ok_days: number; clicks: string | null; impressions: string | null }>(
      `SELECT count(*) FILTER (WHERE status = 'ok')::int AS ok_days,
              sum((value->>'clicks')::numeric) FILTER (WHERE status = 'ok') AS clicks,
              sum((value->>'impressions')::numeric) FILTER (WHERE status = 'ok') AS impressions
         FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND observed_at > now() - interval '${WINDOW_DAYS} days'`,
      [projectId])).rows[0]!;
    const search = gsc.ok_days > 0
      ? { info_class: "connected", window_days: WINDOW_DAYS, days_with_data: gsc.ok_days, clicks: Number(gsc.clicks), impressions: Number(gsc.impressions) }
      : null;

    // GA4 source windows overlap between runs, so only the latest snapshot per source is counted.
    const ga4Rows = (await db.query<{ subject_id: string; observed_at: Date; value: { source?: string; channel: string; sessions: number; keyEvents?: number } }>(
      `SELECT DISTINCT ON (subject_id) subject_id, observed_at, value FROM observations
        WHERE project_id = $1 AND subject_type = 'ga4_source_window' AND status = 'ok' AND observed_at > now() - interval '${WINDOW_DAYS} days'
        ORDER BY subject_id, observed_at DESC`, [projectId])).rows;
    const byChannel = new Map<string, { sessions: number; keyEvents: number }>();
    for (const r of ga4Rows) {
      const c = byChannel.get(r.value.channel) ?? { sessions: 0, keyEvents: 0 };
      c.sessions += Number(r.value.sessions ?? 0);
      c.keyEvents += Number(r.value.keyEvents ?? 0);
      byChannel.set(r.value.channel, c);
    }
    // AI conversions per AI source: key events (leads) over sessions; rate is null when there are no sessions (never 0 by default).
    const aiSources = ga4Rows.filter((r) => r.value.channel === "ai_referral").map((r) => {
      const sessions = Number(r.value.sessions ?? 0), keyEvents = Number(r.value.keyEvents ?? 0);
      return { source: r.value.source ?? r.subject_id.split(":").slice(1).join(":"), sessions, keyEvents, conversionRate: sessions > 0 ? keyEvents / sessions : null };
    }).sort((a, b) => b.sessions - a.sessions);
    const analytics = ga4Rows.length
      ? { info_class: "connected", window_days: WINDOW_DAYS, channels: [...byChannel].map(([channel, v]) => ({ channel, ...v })), aiSources }
      : null;

    const verdicts = (await db.query<{ verdict: string | null; n: number }>(
      `SELECT value->>'verdict' AS verdict, count(*)::int AS n FROM (
         SELECT DISTINCT ON (subject_id) subject_id, value FROM observations
          WHERE project_id = $1 AND subject_type = 'gsc_url_inspection' AND status = 'ok' ORDER BY subject_id, observed_at DESC) latest
       GROUP BY 1`, [projectId])).rows;
    const inspections = verdicts.length ? { info_class: "connected", verdicts: Object.fromEntries(verdicts.map((r) => [r.verdict ?? "UNKNOWN", r.n])) } : null;

    const latestRun = (await db.query("SELECT id, status, failure_reason, pages_crawled, max_pages, started_at, finished_at, created_at FROM crawl_runs WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0] ?? null;
    const openRules = new Map((await db.query<{ rule_id: string; n: number }>(
      "SELECT rule_id, count(*)::int AS n FROM findings WHERE project_id = $1 AND state IN ('open','in_action') GROUP BY rule_id", [projectId])).rows.map((r) => [r.rule_id, r.n]));
    // Applicability: a check with no relevant pages is "not_applicable", never "pass".
    const app = lastCrawl ? (await db.query<{ ok: number; articles: number; products: number }>(
      `SELECT count(*) FILTER (WHERE fetch_status = 'ok')::int AS ok,
              count(*) FILTER (WHERE fetch_status = 'ok' AND EXISTS (SELECT 1 FROM jsonb_array_elements(schema_blocks) b WHERE b->'types' ?| ARRAY['Article','BlogPosting','NewsArticle']))::int AS articles,
              count(*) FILTER (WHERE fetch_status = 'ok' AND EXISTS (SELECT 1 FROM jsonb_array_elements(schema_blocks) b WHERE b->'product' IS NOT NULL AND b->>'product' <> 'null'))::int AS products
         FROM crawl_pages WHERE crawl_run_id = $1`, [lastCrawl.id])).rows[0]! : null;
    const applicable = (ruleId: string) => !app ? true : ruleId === "product-schema-incomplete" ? app.products > 0
      : ["extract-question-headings-missing", "summary-block-missing"].includes(ruleId) ? app.articles > 0 : app.ok > 0;
    const aiReadiness = AI_READINESS.map((ruleId) => ({ ruleId, status: !lastCrawl ? "unknown" : openRules.has(ruleId) ? "fail" : applicable(ruleId) ? "pass" : "not_applicable", affected: openRules.get(ruleId) ?? 0 }));
    const aiBots = (await db.query<{ bot: string; status: string; access: string | null }>(
      `SELECT DISTINCT ON (subject_id) subject_id AS bot, status, value->>'access' AS access FROM observations
        WHERE project_id = $1 AND subject_type = 'ai_bot_access' ORDER BY subject_id, observed_at DESC`, [projectId])).rows
      .map((r) => ({ bot: r.bot, access: r.status === "ok" && r.access ? r.access : "unknown" }));
    const blockers = (await db.query(
      "SELECT id, rule_id, severity, template_key, affected_count, evidence->>'title' AS title FROM findings WHERE project_id = $1 AND state IN ('open','in_action') AND rule_id = ANY($2) AND severity IN ('critical','high') ORDER BY affected_count DESC LIMIT 10",
      [projectId, [...INDEXABILITY_BLOCKER_IDS]])).rows;

    const connectors = (await db.query<{ status: string; n: number }>(
      "SELECT status, count(*)::int AS n FROM connectors WHERE project_id = $1 GROUP BY status", [projectId])).rows;

    return {
      project: { id: project.id, name: project.name, root_url: project.root_url },
      isDemo: project.is_demo,
      generatedAt: new Date().toISOString(),
      lastCrawl: lastCrawl ? { info_class: "observed", run_id: lastCrawl.id, pages_crawled: lastCrawl.pages_crawled, finished_at: lastCrawl.finished_at } : null,
      findings,
      latestRun,
      crawlInProgress: !!latestRun && ['queued', 'running'].includes(latestRun.status),
      aiReadiness,
      aiBots,
      crawlable: !/^(localhost|127.|[?::1]?$|0.0.0.0)/i.test(new URL(project.root_url).hostname),
      blockers,
      search,
      analytics,
      inspections,
      connectors: Object.fromEntries(connectors.map((r) => [r.status, r.n])),
    };
  }
}
