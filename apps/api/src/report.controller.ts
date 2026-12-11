import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { aeoVisibility, bofuGaps, buildJourney, buildReport, checkAnswerAgainstFacts, conversationalReason, journeyStage, linkDiff, llmSummary, templateSummary, REPORT_VERSION, type BrandFacts, type MonthInput, type SerpEvidenceItem } from "@ddseo/shared";
import type pg from "pg";
import { SUMMARY_LLM, type SummaryLlm } from "./llm.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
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
/** Same numbers over any window [start, end) compared with [prev, start). Every figure comes from stored observations; none = null. */
export async function gatherWindow(db: Db, projectId: string, label: string, start: Date, end: Date, prev: Date): Promise<MonthInput> {
  const q = async <T = Record<string, unknown>>(sql: string, p: unknown[]) => (await db.query(sql, [projectId, ...p])).rows as T[];
  const proj = (await q<{ root_url: string }>("SELECT root_url FROM projects WHERE id = $1", []))[0]!;
  const host = new URL(proj.root_url).hostname.replace(/^www\./, "").toLowerCase();

  // ---- Win search
  const gsc = async (a: Date, b: Date) => (await q<{ n: number; c: string | null; i: string | null; pos: string | null }>(
    "SELECT count(*)::int n, sum((value->>'clicks')::numeric) c, sum((value->>'impressions')::numeric) i, avg((value->>'position')::numeric) pos FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [a, b]))[0]!;
  const cur = await gsc(start, end), pre = await gsc(prev, start);
  const r1 = (v: string | null) => (v === null ? null : Math.round(Number(v) * 10) / 10);
  const ranks = await q<{ kw: string; rank: number | null; items: SerpEvidenceItem[] | null }>("SELECT DISTINCT ON (subject_id) subject_id AS kw, (value->>'rank')::int AS rank, value->'items' AS items FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND observed_at < $2 ORDER BY subject_id, observed_at DESC", [end]);
  const gaps = bofuGaps(ranks.map((r) => ({ keyword: r.kw, checked: true, ownRank: r.rank })));

  // ---- Map prompts
  const tracked = await q<{ text: string }>("SELECT p.text FROM prompts p JOIN prompt_cohorts c ON c.id = p.cohort_id WHERE c.project_id = $1 AND c.version = (SELECT max(version) FROM prompt_cohorts x WHERE x.project_id = c.project_id AND x.name = c.name)", []);
  const convQ = await q<{ query: string }>("SELECT DISTINCT value->>'query' AS query FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [start, end]);
  const vol = await q<{ v: string | null; n: number }>("SELECT sum(v)::text v, count(*)::int n FROM (SELECT DISTINCT ON (subject_id) (value->>'aiSearchVolume')::numeric v FROM observations WHERE project_id = $1 AND subject_type = 'ai_keyword_volume' AND status = 'ok' AND observed_at < $2 ORDER BY subject_id, observed_at DESC) x WHERE v IS NOT NULL", [end]);

  // ---- Answer clearly / Prove expertise (latest crawl before the window ends; null when never crawled)
  const run = (await q<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' AND finished_at < $2 ORDER BY finished_at DESC LIMIT 1", [end]))[0];
  const rulePages = async (rule: string) => run ? (await q<{ n: number }>("SELECT count(DISTINCT fu.url)::int n FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.rule_id = $2 AND f.state IN ('open','in_action')", [rule]))[0]!.n : null;
  const QUESTION = /^(how|what|why|when|where|who|which|is|are|can|does|do|should|will|ما|ماذا|كيف|لماذا|متى|أين|هل|من)(?:\s|$)/i;
  const qSerps = ranks.filter((r) => QUESTION.test(r.kw) && r.items).map((r) => ({ question: r.kw, items: r.items! }));
  const aeo = qSerps.length ? aeoVisibility(qSerps, host) : null;
  const crawlSig = run ? (await q<{ url: string; sig: Record<string, unknown> | null }>("SELECT url, page_signals AS sig FROM crawl_pages WHERE crawl_run_id = $2 AND fetch_status = 'ok' AND $1::uuid IS NOT NULL LIMIT 5000", [run.id])) : null;
  const EXAMPLE = /[/](case-stud|portfolio|testimonial|success-stor|our-work|projects?|clients?|reviews?)/i;
  const facts = (await q<{ facts: BrandFacts }>("SELECT facts FROM brand_facts WHERE project_id = $1", []))[0]?.facts;

  // ---- Earn mentions
  const ansRows = await q<{ surface: string; mention: boolean; cited: string[]; text: string | null }>("SELECT surface, (coalesce(corrected, extraction)->>'mentionsBrand' = 'true') AS mention, coalesce(coalesce(corrected, extraction)->'citedDomains', '[]'::jsonb) AS cited, answer_text AS text FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [start, end]);
  const prevAns = await q<{ n: number; m: number }>("SELECT count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int m FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [prev, start]);
  const isOwn = (d: string) => { const x = d.toLowerCase().replace(/^www\./, ""); return x === host || x.endsWith(`.${host}`); };
  const bySurface = new Map<string, { n: number; m: number; c: number }>();
  let cites = 0, ownCites = 0, citedAnswers = 0, mentioned = 0;
  for (const a of ansRows) {
    const s = bySurface.get(a.surface) ?? { n: 0, m: 0, c: 0 };
    s.n++; if (a.mention) { s.m++; mentioned++; }
    const own = a.cited.some(isOwn); if (own) { s.c++; citedAnswers++; }
    cites += a.cited.length; ownCites += a.cited.filter(isOwn).length;
    bySurface.set(a.surface, s);
  }
  const snaps = (await q<{ value: { domains: { domain: string }[] }; observed_at: Date }>("SELECT value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot' AND subject_id = $2 AND status = 'ok' AND observed_at < $3 ORDER BY observed_at DESC LIMIT 2", [host, end]));
  const diff = snaps.length === 2 ? linkDiff(snaps[1]!.value.domains.map((d) => d.domain), snaps[0]!.value.domains.map((d) => d.domain)) : null;
  const unl = (await q<{ n: number }>("SELECT count(DISTINCT subject_id)::int n FROM observations WHERE project_id = $1 AND subject_type = 'unlinked_mention' AND status = 'ok' AND (value->>'linked') = 'false' AND observed_at < $2", [end]))[0]!.n;
  const unlSeen = (await q<{ n: number }>("SELECT count(*)::int n FROM observations WHERE project_id = $1 AND subject_type = 'unlinked_mention' AND observed_at < $2", [end]))[0]!.n;

  // ---- Context (traffic) and delivery
  const ga = await q<{ v: { channel: string; sessions: number; keyEvents?: number; purchaseRevenue?: number } }>(
    "SELECT DISTINCT ON (subject_id) value AS v FROM observations WHERE project_id = $1 AND subject_type = 'ga4_source_window' AND status = 'ok' AND observed_at >= $2 AND observed_at < $3 ORDER BY subject_id, observed_at DESC", [start, end]);
  const sum = (f: (x: typeof ga[number]["v"]) => number, only?: string) => ga.length ? ga.filter((r) => !only || r.v.channel === only).reduce((a, r) => a + f(r.v), 0) : null;
  const act = (await q<{ created: number; open: number }>("SELECT count(*) FILTER (WHERE created_at >= $2 AND created_at < $3)::int created, count(*) FILTER (WHERE technical_status NOT IN ('verified','done'))::int open FROM actions WHERE project_id = $1", [start, end]))[0]!;
  const ver = (await q<{ n: number }>("SELECT count(DISTINCT v.action_id)::int n FROM validations v JOIN actions a ON a.id = v.action_id WHERE a.project_id = $1 AND v.passed AND v.checked_at >= $2 AND v.checked_at < $3", [start, end]))[0]!.n;

  const flags = facts && ansRows.length ? ansRows.reduce((a, r) => a + (r.text ? checkAnswerAgainstFacts(r.text, facts).length : 0), 0) : facts ? 0 : null;
  const pagesWith = (test: (s: Record<string, unknown>, url: string) => boolean) => crawlSig ? crawlSig.filter((r) => test(r.sig ?? {}, r.url)).length : null;
  return {
    month: label,
    search: { clicks: cur.n ? Number(cur.c) : null, clicksPrev: pre.n ? Number(pre.c) : null, impressions: cur.n ? Number(cur.i) : null, impressionsPrev: pre.n ? Number(pre.i) : null, avgPosition: cur.n ? r1(cur.pos) : null, avgPositionPrev: pre.n ? r1(pre.pos) : null,
      keywordsTracked: ranks.length || null, keywordsTop3: ranks.length ? ranks.filter((r) => r.rank !== null && r.rank <= 3).length : null, keywordsTop10: ranks.length ? ranks.filter((r) => r.rank !== null && r.rank <= 10).length : null,
      bofuGaps: ranks.length ? gaps.length : null, alternativesGaps: ranks.length ? gaps.filter((g) => g.kind === "alternatives").length : null },
    prompts: { tracked: tracked.length || null, conversationalQueries: convQ.length ? convQ.filter((r) => conversationalReason(r.query ?? "")).length : null,
      journeyCells: tracked.length ? new Set(tracked.map((p) => journeyStage(p.text))).size : null, aiVolume: vol[0]!.n ? Number(vol[0]!.v) : null },
    answer: { questionHeadingsMissing: await rulePages("extract-question-headings-missing"), answerTooLong: await rulePages("answer-too-long"), summaryMissing: await rulePages("summary-block-missing"), tableImages: await rulePages("comparison-table-as-image"), dateMismatch: await rulePages("visible-date-mismatch"), schemaInvalid: await rulePages("schema-json-invalid"),
      aeoQuestions: aeo ? aeo.questions : null, paaOwn: aeo ? aeo.paaOwn.numerator : null, snippetOwn: aeo ? aeo.featuredSnippetOwn.numerator : null, aioCitesOwn: aeo ? aeo.aiOverviewCitesOwn.numerator : null },
    expertise: { authorMissing: await rulePages("eeat-author-missing"), policyPagesMissing: await rulePages("eeat-policy-pages-missing"), orgSchemaMissing: await rulePages("schema-organization-missing"),
      dataPages: pagesWith((s) => Number(s.tables ?? 0) > 0), examplePages: pagesWith((_, u) => EXAMPLE.test(new URL(u).pathname)), factFlags: flags },
    mentions: { answers: ansRows.length || null, mentionRate: ansRows.length ? mentioned / ansRows.length : null, mentionRatePrev: prevAns[0]!.n ? prevAns[0]!.m / prevAns[0]!.n : null, citationRate: ansRows.length ? citedAnswers / ansRows.length : null,
      bySurface: [...bySurface].map(([surface, s]) => ({ surface, mentionRate: s.m / s.n, citationRate: s.c / s.n, answers: s.n })).sort((a, b) => a.surface.localeCompare(b.surface)),
      ownCitationShare: cites ? ownCites / cites : null, newDomains: diff ? diff.new.length : null, lostDomains: diff ? diff.lost.length : null, unlinkedMentions: unlSeen ? unl : null },
    context: { sessions: sum((v) => Number(v.sessions ?? 0)), aiSessions: sum((v) => Number(v.sessions ?? 0), "ai_referral"), keyEvents: sum((v) => Number(v.keyEvents ?? 0)), aiKeyEvents: sum((v) => Number(v.keyEvents ?? 0), "ai_referral"), revenue: sum((v) => Number(v.purchaseRevenue ?? 0)), aiRevenue: sum((v) => Number(v.purchaseRevenue ?? 0), "ai_referral") },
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
