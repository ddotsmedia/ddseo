import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { buildJourney, buildReport, conversationalReason, llmSummary, templateSummary, REPORT_VERSION, type MonthInput } from "@ddseo/shared";
import type pg from "pg";
import { SUMMARY_LLM, type SummaryLlm } from "./llm.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const AI_READINESS = ["ai-bot-meta-noindex", "robots-txt-error", "schema-json-invalid", "schema-organization-missing", "main-text-missing", "extract-question-headings-missing", "summary-block-missing", "product-schema-incomplete"];
const nz = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException("month must be YYYY-MM");
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const prev = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  return { start, end, prev };
}
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

/** Gathers one month of numbers from stored data. No rows = null (never 0). */
export async function gatherMonth(db: Db, projectId: string, month: string): Promise<MonthInput> {
  const { start, end, prev } = monthBounds(month);
  return gatherWindow(db, projectId, month, start, end, prev);
}
/** Same numbers over any window [start, end) compared with [prev, start). */
export async function gatherWindow(db: Db, projectId: string, label: string, start: Date, end: Date, prev: Date): Promise<MonthInput> {
  const month = label;
  const q = async <T = Record<string, unknown>>(sql: string, p: unknown[]) => (await db.query(sql, [projectId, ...p])).rows as T[];
  const gsc = async (a: Date, b: Date) => (await q<{ n: number; c: string | null; i: string | null }>(
    "SELECT count(*)::int n, sum((value->>'clicks')::numeric) c, sum((value->>'impressions')::numeric) i FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [a, b]))[0]!;
  const cur = await gsc(start, end), pre = await gsc(prev, start);

  const run = (await q<{ pages_crawled: number }>("SELECT pages_crawled FROM crawl_runs WHERE project_id = $1 AND status = 'completed' AND finished_at < $2 ORDER BY finished_at DESC LIMIT 1", [end]))[0];
  const sev = Object.fromEntries((await q<{ severity: string; pages: number }>(
    "SELECT f.severity, count(DISTINCT fu.url)::int pages FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') GROUP BY f.severity", [])).map((r) => [r.severity, r.pages]));
  const blockers = run ? (await q<{ n: number }>("SELECT count(*)::int n FROM findings WHERE project_id = $1 AND state IN ('open','in_action') AND severity IN ('critical','high') AND rule_id = ANY($2)", [["noindex-in-sitemap", "robots-blocked-in-sitemap", "canonical-conflict", "http-error-status", "robots-txt-error"]]))[0]!.n : null;
  const failingAi = run ? (await q<{ n: number }>("SELECT count(DISTINCT rule_id)::int n FROM findings WHERE project_id = $1 AND state IN ('open','in_action') AND rule_id = ANY($2)", [AI_READINESS]))[0]!.n : null;

  const ranks = await q<{ rank: number | null }>("SELECT DISTINCT ON (subject_id) (value->>'rank')::int AS rank FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND observed_at < $2 ORDER BY subject_id, observed_at DESC", [end]);
  const mention = async (a: Date, b: Date) => (await q<{ n: number; m: number }>(
    "SELECT count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int m FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [a, b]))[0]!;
  const mc = await mention(start, end), mp = await mention(prev, start);

  const ga = await q<{ v: { channel: string; sessions: number; keyEvents?: number; purchaseRevenue?: number } }>(
    "SELECT DISTINCT ON (subject_id) value AS v FROM observations WHERE project_id = $1 AND subject_type = 'ga4_source_window' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3 ORDER BY subject_id, observed_at DESC", [start, end]);
  const sum = (f: (x: typeof ga[number]["v"]) => number, only?: string) => ga.length ? ga.filter((r) => !only || r.v.channel === only).reduce((a, r) => a + f(r.v), 0) : null;

  // Pages affected per content rule in the latest crawl; null when the project has never been crawled (unknown, not 0).
  const rulePages = async (rule: string) => run ? (await q<{ n: number }>("SELECT count(DISTINCT fu.url)::int n FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.rule_id = $2 AND f.state IN ('open','in_action')", [rule]))[0]!.n : null;
  const host = (await q<{ root_url: string }>("SELECT root_url FROM projects WHERE id = $1", []))[0]!.root_url;
  const cite = (await q<{ n: number; c: number }>("SELECT count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->'citedDomains' ? $4)::int c FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [start, end, new URL(host).hostname.replace(/^www./, "")]))[0]!;
  const prompts = (await q<{ n: number }>("SELECT count(*)::int n FROM prompts p JOIN prompt_cohorts c ON c.id = p.cohort_id WHERE c.project_id = $1 AND c.version = (SELECT max(version) FROM prompt_cohorts x WHERE x.project_id = c.project_id AND x.name = c.name)", []))[0]!.n;
  const convQ = (await q<{ query: string }>("SELECT DISTINCT value->>'query' AS query FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [start, end]));
  const facts = (await q<{ facts: Record<string, unknown> }>("SELECT facts FROM brand_facts WHERE project_id = $1", []))[0];
  const filled = facts ? Object.values(facts.facts).filter((v) => (Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : v !== null && v !== undefined && !(typeof v === "object" && Object.keys(v as object).length === 0))).length : null;

  const act = (await q<{ created: number; open: number }>("SELECT count(*) FILTER (WHERE created_at >= $2 AND created_at < $3)::int created, count(*) FILTER (WHERE technical_status <> 'verified')::int open FROM actions WHERE project_id = $1", [start, end]))[0]!;
  const ver = (await q<{ n: number }>("SELECT count(DISTINCT v.action_id)::int n FROM validations v JOIN actions a ON a.id = v.action_id WHERE a.project_id = $1 AND v.passed AND v.checked_at >= $2 AND v.checked_at < $3", [start, end]))[0]!.n;

  return {
    month,
    technical: { pagesCrawled: run?.pages_crawled ?? null, criticalPages: run ? sev.critical ?? 0 : null, highPages: run ? sev.high ?? 0 : null, mediumPages: run ? sev.medium ?? 0 : null, indexabilityBlockers: blockers },
    search: { clicks: cur.n ? Number(cur.c) : null, clicksPrev: pre.n ? Number(pre.c) : null, impressions: cur.n ? Number(cur.i) : null, impressionsPrev: pre.n ? Number(pre.i) : null, keywordsTop10: ranks.length ? ranks.filter((r) => r.rank !== null && r.rank <= 10).length : null, keywordsTracked: ranks.length || null },
    ai: { mentionRate: mc.n ? mc.m / mc.n : null, mentionRatePrev: mp.n ? mp.m / mp.n : null, answers: mc.n || null, aiReadinessFailing: failingAi, citationRate: cite.n ? cite.c / cite.n : null, promptsTracked: prompts || null, conversationalQueries: convQ.length ? convQ.filter((r) => conversationalReason(r.query ?? "")).length : null },
    content: { mainTextMissing: await rulePages("main-text-missing"), summaryMissing: await rulePages("summary-block-missing"), questionHeadingsMissing: await rulePages("extract-question-headings-missing"), schemaInvalid: await rulePages("schema-json-invalid"), authorMissing: await rulePages("eeat-author-missing"), orgSchemaMissing: await rulePages("schema-organization-missing"), brandFacts: filled },
    traffic: { sessions: sum((v) => Number(v.sessions ?? 0)), aiSessions: sum((v) => Number(v.sessions ?? 0), "ai_referral"), keyEvents: sum((v) => Number(v.keyEvents ?? 0)), aiKeyEvents: sum((v) => Number(v.keyEvents ?? 0), "ai_referral"), revenue: sum((v) => Number(v.purchaseRevenue ?? 0)), aiRevenue: sum((v) => Number(v.purchaseRevenue ?? 0), "ai_referral") },
    delivery: { actionsCreated: act.created, actionsVerified: ver, actionsOpen: act.open },
  };
}

/** Five-pillar client report and monthly summary. The summary is `generated` class: each claim links to the metric ids it rests on. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class ReportController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(SUMMARY_LLM) private readonly llm: SummaryLlm) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  /** Unified analytics: rolling window (default 28 days) vs the window before it, and the journey stages. Computed on read from stored observations. */
  @Get("projects/:projectId/analytics")
  analytics(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("days") daysRaw?: string) {
    const days = Math.min(90, Math.max(7, Number.isInteger(Number(daysRaw)) && Number(daysRaw) > 0 ? Number(daysRaw) : 28));
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const end = new Date(), start = new Date(end.getTime() - days * 86_400_000), prev = new Date(start.getTime() - days * 86_400_000);
      const report = buildReport(await gatherWindow(db, projectId, `last-${days}-days`, start, end, prev));
      return { days, start, end, report, journey: buildJourney(report) };
    });
  }

  @Get("projects/:projectId/monthly-reports")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT id, to_char(month, 'YYYY-MM') AS month, report_version, summary->>'generatedBy' AS generated_by, created_at FROM monthly_reports WHERE project_id = $1 ORDER BY month DESC LIMIT 36", [projectId])).rows;
    });
  }

  @Get("projects/:projectId/monthly-report")
  get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("month") month?: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const m = month ?? lastMonth();
      monthBounds(m);
      const row = (await db.query("SELECT report, summary, created_at FROM monthly_reports WHERE project_id = $1 AND month = $2::date", [projectId, `${m}-01`])).rows[0];
      return row ? { month: m, stored: true, createdAt: row.created_at, report: row.report, summary: row.summary } : { month: m, stored: false, report: null, summary: null };
    });
  }

  /** Builds and stores (replaces) the report for a month from current stored data. */
  @Post("projects/:projectId/monthly-report")
  @Roles(...WRITE)
  generate(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { month?: string }) {
    const m = body?.month ?? lastMonth();
    monthBounds(m);
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const report = buildReport(await gatherMonth(db, projectId, m));
      const summary = this.llm.call ? await llmSummary(report, this.llm.call, this.llm.model) : templateSummary(report);
      await db.query(
        `INSERT INTO monthly_reports (org_id, project_id, month, report_version, report, summary, generated_by) VALUES ($1,$2,$3::date,$4,$5,$6,$7)
         ON CONFLICT (project_id, month) DO UPDATE SET report_version = EXCLUDED.report_version, report = EXCLUDED.report, summary = EXCLUDED.summary, generated_by = EXCLUDED.generated_by, created_at = now()`,
        [t.orgId, projectId, `${m}-01`, REPORT_VERSION, JSON.stringify(report), JSON.stringify(summary), userId]);
      return { month: m, stored: true, report, summary };
    });
  }
}
void nz;
