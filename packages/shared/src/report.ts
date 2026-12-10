/**
 * Five-pillar client report + monthly summary (report-v3: plan §2G pillars). Pure functions: the API gathers numbers from stored observations,
 * this module shapes them. A metric with no data is value null (never 0). Every summary claim names the metric ids it rests on,
 * and an LLM-written claim is dropped unless every number in it can be traced to those metrics.
 */
export const REPORT_VERSION = "report-v3";
/** Plan §2G pillars, in order. "Work delivered" is a separate section, not a pillar. */
export type PillarKey = "win_search" | "map_prompts" | "answer_clearly" | "prove_expertise" | "earn_mentions" | "delivery";
export type ReportInfoClass = "observed" | "connected" | "derived";

export interface ReportMetric { id: string; label: string; value: number | null; previous: number | null; unit: "count" | "ratio"; infoClass: ReportInfoClass; source: string; denominator?: number | null; lowerIsBetter?: boolean }
export interface ReportPillar { key: PillarKey; title: string; metrics: ReportMetric[] }
export interface MonthlyReport { version: string; month: string; pillars: ReportPillar[]; delivery: ReportPillar }

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Raw numbers for one month (and the month before, where history exists). null = no data. */
export interface MonthInput {
  month: string;                                                    // YYYY-MM
  technical: { pagesCrawled: number | null; criticalPages: number | null; highPages: number | null; mediumPages: number | null; indexabilityBlockers: number | null };
  search: { clicks: number | null; clicksPrev: number | null; impressions: number | null; impressionsPrev: number | null; keywordsTop10: number | null; keywordsTracked: number | null };
  ai: { mentionRate: number | null; mentionRatePrev: number | null; answers: number | null; aiReadinessFailing: number | null; citationRate: number | null; promptsTracked: number | null; conversationalQueries: number | null };
  /** Pages affected by each content/structure rule in the latest crawl (null = never crawled). */
  content: { mainTextMissing: number | null; summaryMissing: number | null; questionHeadingsMissing: number | null; schemaInvalid: number | null; authorMissing: number | null; orgSchemaMissing: number | null; brandFacts: number | null };
  traffic: { sessions: number | null; aiSessions: number | null; keyEvents: number | null; aiKeyEvents: number | null; revenue: number | null; aiRevenue: number | null };
  delivery: { actionsCreated: number | null; actionsVerified: number | null; actionsOpen: number | null };
}

const M = (id: string, label: string, value: unknown, o: Partial<ReportMetric> & { source: string; infoClass: ReportInfoClass }): ReportMetric =>
  ({ id, label, value: n(value), previous: n(o.previous), unit: "count", ...o });

export function buildReport(i: MonthInput): MonthlyReport {
  const crawler = { source: "crawler", infoClass: "observed" as const, lowerIsBetter: true };
  const ga4 = { source: "Google Analytics 4", infoClass: "connected" as const };
  return {
    version: REPORT_VERSION, month: i.month,
    pillars: [
      { key: "win_search", title: "Win search", metrics: [
        M("search.clicks", "Search clicks", i.search.clicks, { previous: i.search.clicksPrev, source: "Google Search Console", infoClass: "connected" }),
        M("search.impressions", "Search impressions", i.search.impressions, { previous: i.search.impressionsPrev, source: "Google Search Console", infoClass: "connected" }),
        M("search.keywords_top10", "Tracked keywords in the top 10", i.search.keywordsTop10, { denominator: i.search.keywordsTracked, source: "rank tracking", infoClass: "observed" }),
        M("tech.blockers", "Indexability blockers", i.technical.indexabilityBlockers, crawler),
        M("tech.critical_pages", "Pages with critical issues", i.technical.criticalPages, crawler),
        M("tech.high_pages", "Pages with high issues", i.technical.highPages, crawler),
        M("tech.pages_crawled", "Pages in the last crawl", i.technical.pagesCrawled, { source: "crawler", infoClass: "observed" }),
        M("traffic.sessions", "Sessions", i.traffic.sessions, ga4),
        M("traffic.key_events", "Key events (leads)", i.traffic.keyEvents, ga4),
        M("traffic.revenue", "Revenue (as recorded in GA4)", i.traffic.revenue, ga4),
      ] },
      { key: "map_prompts", title: "Map prompts", metrics: [
        M("prompts.tracked", "AI prompts you track", i.ai.promptsTracked, { source: "DDSEO prompt cohorts", infoClass: "observed" }),
        M("prompts.conversational_queries", "Question-style queries people already search", i.ai.conversationalQueries, { source: "Google Search Console", infoClass: "connected" }),
        M("ai.answers", "AI answers collected", i.ai.answers, { source: "AI answer sampling", infoClass: "observed" }),
      ] },
      { key: "answer_clearly", title: "Answer clearly", metrics: [
        M("answer.main_text_missing", "Pages with no extractable main text", i.content.mainTextMissing, crawler),
        M("answer.summary_missing", "Pages with no summary block", i.content.summaryMissing, crawler),
        M("answer.question_headings_missing", "Pages with no question-style headings", i.content.questionHeadingsMissing, crawler),
        M("answer.schema_invalid", "Pages with invalid structured data", i.content.schemaInvalid, crawler),
        M("ai.readiness_failing", "AI-readiness checks failing", i.ai.aiReadinessFailing, crawler),
      ] },
      { key: "prove_expertise", title: "Prove expertise", metrics: [
        M("expertise.author_missing", "Pages with no author shown", i.content.authorMissing, crawler),
        M("expertise.org_schema_missing", "Pages missing organisation markup", i.content.orgSchemaMissing, crawler),
        M("expertise.brand_facts", "Brand facts you have confirmed", i.content.brandFacts, { source: "DDSEO brand facts", infoClass: "observed" }),
      ] },
      { key: "earn_mentions", title: "Earn mentions", metrics: [
        { ...M("ai.mention_rate", "Share of AI answers that mention your brand", i.ai.mentionRate, { previous: i.ai.mentionRatePrev, source: "AI answer sampling", infoClass: "observed", denominator: i.ai.answers }), unit: "ratio" },
        { ...M("ai.citation_rate", "Share of AI answers that cite your site", i.ai.citationRate, { source: "AI answer sampling", infoClass: "observed", denominator: i.ai.answers }), unit: "ratio" },
        M("traffic.ai_sessions", "Sessions from AI assistants", i.traffic.aiSessions, ga4),
        M("traffic.ai_key_events", "Key events from AI assistants", i.traffic.aiKeyEvents, ga4),
        M("traffic.ai_revenue", "Revenue from AI assistants", i.traffic.aiRevenue, ga4),
      ] },
    ],
    delivery: { key: "delivery", title: "Work delivered", metrics: [
      M("delivery.created", "Actions created", i.delivery.actionsCreated, { source: "DDSEO actions", infoClass: "observed" }),
      M("delivery.verified", "Fixes verified by re-crawl", i.delivery.actionsVerified, { source: "DDSEO validations", infoClass: "observed" }),
      M("delivery.open", "Actions still open", i.delivery.actionsOpen, { source: "DDSEO actions", infoClass: "observed", lowerIsBetter: true }),
    ] },
  };
}

export const allMetrics = (r: MonthlyReport) => [...r.pillars, r.delivery].flatMap((p) => p.metrics);
const fmt = (m: ReportMetric, v: number) => (m.unit === "ratio" ? `${Math.round(v * 1000) / 10}%` : String(v));

export interface Claim { text: string; metricIds: string[] }
export interface Summary { generatedBy: "template" | "llm"; model: string | null; claims: Claim[]; dropped: number; infoClass: "generated" }

/** Deterministic summary: one sentence per metric with data, comparing with last month where we have it; missing data is stated, never zero. */
export function templateSummary(r: MonthlyReport): Summary {
  const claims: Claim[] = [];
  const missing: string[] = [];
  for (const m of allMetrics(r)) {
    if (m.value === null) { missing.push(m.id); continue; }
    if (m.previous !== null && m.previous !== m.value) {
      const d = m.value - m.previous, pct = m.previous !== 0 ? Math.round((d / m.previous) * 100) : null;
      claims.push({ text: `${m.label}: ${fmt(m, m.value)}, ${d > 0 ? "up" : "down"} from ${fmt(m, m.previous)} last month${pct !== null && m.unit === "count" ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}.`, metricIds: [m.id] });
    } else claims.push({ text: `${m.label}: ${fmt(m, m.value)}${m.previous !== null ? ", unchanged from last month" : ""}.`, metricIds: [m.id] });
  }
  if (missing.length) claims.push({ text: `No data this month for: ${missing.map((id) => allMetrics(r).find((m) => m.id === id)!.label).join("; ")}. These are unknown, not zero.`, metricIds: missing });
  return { generatedBy: "template", model: null, claims, dropped: 0, infoClass: "generated" };
}

const NUM = /\d[\d,]*(?:\.\d+)?/g;
/** Every number in the claim must be one of the cited metrics' values/previous/difference/percent change (tolerance for rounding). */
export function claimIsGrounded(r: MonthlyReport, c: Claim): boolean {
  if (!c.text || !c.metricIds.length) return false;
  const byId = new Map(allMetrics(r).map((m) => [m.id, m]));
  const allowed: number[] = [];
  for (const id of c.metricIds) {
    const m = byId.get(id);
    if (!m) return false;
    for (const v of [m.value, m.previous, m.denominator ?? null]) if (v !== null) { allowed.push(v); if (m.unit === "ratio") allowed.push(v * 100); }
    if (m.value !== null && m.previous !== null) {
      const d = m.value - m.previous;
      allowed.push(Math.abs(d), Math.abs(d) * (m.unit === "ratio" ? 100 : 1));
      if (m.previous !== 0) allowed.push(Math.abs(Math.round((d / m.previous) * 100)), Math.abs((d / m.previous) * 100));
    }
  }
  const nums = (c.text.match(NUM) ?? []).map((s) => Number(s.replace(/,/g, "")));
  return nums.every((x) => allowed.some((a) => Math.abs(a - x) <= 0.051 || Math.abs(Math.round(a) - x) < 1e-9));
}

export type Llm = (p: { system: string; user: string }) => Promise<string>;
export const SUMMARY_SYSTEM = "You write a short monthly summary of an SEO and AI-search report for a client. Use ONLY the metrics given. Reply with a JSON array of at most 6 objects {\"text\": string, \"metricIds\": string[]}. Each text is one plain sentence; every number in it must come from the metrics you cite in metricIds. Do not give advice, do not claim causes, state missing data as unknown (never zero). No markdown.";

/** LLM summary with grounding: ungrounded claims are dropped; fewer than 2 grounded claims (or any failure) falls back to the template. */
export async function llmSummary(r: MonthlyReport, llm: Llm, model: string): Promise<Summary> {
  try {
    const raw = await llm({ system: SUMMARY_SYSTEM, user: JSON.stringify(allMetrics(r).map((m) => ({ id: m.id, label: m.label, value: m.value, previousMonth: m.previous, outOf: m.denominator ?? undefined, unit: m.unit }))) });
    const arr = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1)) as Claim[];
    if (!Array.isArray(arr)) throw new Error("not an array");
    const cleaned = arr.filter((c) => c && typeof c.text === "string" && Array.isArray(c.metricIds)).slice(0, 6).map((c) => ({ text: c.text.trim().slice(0, 400), metricIds: c.metricIds.map(String) }));
    const grounded = cleaned.filter((c) => claimIsGrounded(r, c));
    if (grounded.length < 2) return { ...templateSummary(r), dropped: arr.length };
    return { generatedBy: "llm", model, claims: grounded, dropped: arr.length - grounded.length, infoClass: "generated" };
  } catch { return templateSummary(r); }
}

/** Customer journey: found (search) → cited (AI answers) → visited (sessions) → chosen (leads, revenue). Each stage lists its own metrics and sources; there is deliberately no combined score. */
export const JOURNEY_STAGES: { key: "found" | "cited" | "visited" | "chosen"; title: string; metricIds: string[] }[] = [
  { key: "found", title: "Found in search", metricIds: ["search.impressions", "search.clicks", "search.keywords_top10"] },
  { key: "cited", title: "Cited by AI answers", metricIds: ["ai.mention_rate", "ai.answers"] },
  { key: "visited", title: "Visited", metricIds: ["traffic.sessions", "traffic.ai_sessions"] },
  { key: "chosen", title: "Chosen (leads and revenue)", metricIds: ["traffic.key_events", "traffic.ai_key_events", "traffic.revenue", "traffic.ai_revenue"] },
];
export function buildJourney(r: MonthlyReport) {
  const byId = new Map(allMetrics(r).map((m) => [m.id, m]));
  return JOURNEY_STAGES.map((s) => ({ key: s.key, title: s.title, metrics: s.metricIds.map((id) => byId.get(id)!) }));
}
