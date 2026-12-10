import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { INDEXABILITY_BLOCKER_IDS } from "@ddseo/audit-rules";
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
