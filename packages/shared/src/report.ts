/**
 * Five-pillar client report + monthly summary (report-v2: adds revenue metrics). Pure functions: the API gathers numbers from stored observations,
 * this module shapes them. A metric with no data is value null (never 0). Every summary claim names the metric ids it rests on,
 * and an LLM-written claim is dropped unless every number in it can be traced to those metrics.
 */
export const REPORT_VERSION = "report-v2";
export type PillarKey = "technical" | "search" | "ai" | "traffic" | "delivery";
export type ReportInfoClass = "observed" | "connected" | "derived";

export interface ReportMetric { id: string; label: string; value: number | null; previous: number | null; unit: "count" | "ratio"; infoClass: ReportInfoClass; source: string; denominator?: number | null; lowerIsBetter?: boolean }
export interface ReportPillar { key: PillarKey; title: string; metrics: ReportMetric[] }
export interface MonthlyReport { version: string; month: string; pillars: ReportPillar[] }

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Raw numbers for one month (and the month before, where history exists). null = no data. */
export interface MonthInput {
  month: string;                                                    // YYYY-MM
  technical: { pagesCrawled: number | null; criticalPages: number | null; highPages: number | null; mediumPages: number | null; indexabilityBlockers: number | null };
  search: { clicks: number | null; clicksPrev: number | null; impressions: number | null; impressionsPrev: number | null; keywordsTop10: number | null; keywordsTracked: number | null };
  ai: { mentionRate: number | null; mentionRatePrev: number | null; answers: number | null; aiReadinessFailing: number | null };
  traffic: { sessions: number | null; aiSessions: number | null; keyEvents: number | null; aiKeyEvents: number | null; revenue: number | null; aiRevenue: number | null };
  delivery: { actionsCreated: number | null; actionsVerified: number | null; actionsOpen: number | null };
}

const M = (id: string, label: string, value: unknown, o: Partial<ReportMetric> & { source: string; infoClass: ReportInfoClass }): ReportMetric =>
  ({ id, label, value: n(value), previous: n(o.previous), unit: "count", ...o });

export function buildReport(i: MonthInput): MonthlyReport {
  return {
    version: REPORT_VERSION, month: i.month,
    pillars: [
      { key: "technical", title: "Technical health", metrics: [
        M("tech.pages_crawled", "Pages in the last crawl", i.technical.pagesCrawled, { source: "crawler", infoClass: "observed" }),
        M("tech.critical_pages", "Pages with critical issues", i.technical.criticalPages, { source: "crawler", infoClass: "observed", lowerIsBetter: true }),
        M("tech.high_pages", "Pages with high issues", i.technical.highPages, { source: "crawler", infoClass: "observed", lowerIsBetter: true }),
        M("tech.medium_pages", "Pages with medium issues", i.technical.mediumPages, { source: "crawler", infoClass: "observed", lowerIsBetter: true }),
        M("tech.blockers", "Indexability blockers", i.technical.indexabilityBlockers, { source: "crawler", infoClass: "observed", lowerIsBetter: true }),
      ] },
      { key: "search", title: "Search visibility", metrics: [
        M("search.clicks", "Search clicks", i.search.clicks, { previous: i.search.clicksPrev, source: "Google Search Console", infoClass: "connected" }),
        M("search.impressions", "Search impressions", i.search.impressions, { previous: i.search.impressionsPrev, source: "Google Search Console", infoClass: "connected" }),
        M("search.keywords_top10", "Tracked keywords in the top 10", i.search.keywordsTop10, { denominator: i.search.keywordsTracked, source: "rank tracking", infoClass: "observed" }),
      ] },
      { key: "ai", title: "AI visibility", metrics: [
        { ...M("ai.mention_rate", "Share of AI answers that mention your brand", i.ai.mentionRate, { previous: i.ai.mentionRatePrev, source: "AI answer sampling", infoClass: "observed", denominator: i.ai.answers }), unit: "ratio" },
        M("ai.answers", "AI answers collected", i.ai.answers, { source: "AI answer sampling", infoClass: "observed" }),
        M("ai.readiness_failing", "AI-readiness checks failing", i.ai.aiReadinessFailing, { source: "crawler", infoClass: "observed", lowerIsBetter: true }),
      ] },
      { key: "traffic", title: "Traffic and conversions", metrics: [
        M("traffic.sessions", "Sessions", i.traffic.sessions, { source: "Google Analytics 4", infoClass: "connected" }),
        M("traffic.ai_sessions", "Sessions from AI assistants", i.traffic.aiSessions, { source: "Google Analytics 4", infoClass: "connected" }),
        M("traffic.key_events", "Key events (leads)", i.traffic.keyEvents, { source: "Google Analytics 4", infoClass: "connected" }),
        M("traffic.ai_key_events", "Key events from AI assistants", i.traffic.aiKeyEvents, { source: "Google Analytics 4", infoClass: "connected" }),
        M("traffic.revenue", "Revenue (as recorded in GA4)", i.traffic.revenue, { source: "Google Analytics 4", infoClass: "connected" }),
        M("traffic.ai_revenue", "Revenue from AI assistants", i.traffic.aiRevenue, { source: "Google Analytics 4", infoClass: "connected" }),
      ] },
      { key: "delivery", title: "Work delivered", metrics: [
        M("delivery.created", "Actions created", i.delivery.actionsCreated, { source: "DDSEO actions", infoClass: "observed" }),
        M("delivery.verified", "Fixes verified by re-crawl", i.delivery.actionsVerified, { source: "DDSEO validations", infoClass: "observed" }),
        M("delivery.open", "Actions still open", i.delivery.actionsOpen, { source: "DDSEO actions", infoClass: "observed", lowerIsBetter: true }),
      ] },
    ],
  };
}

export const allMetrics = (r: MonthlyReport) => r.pillars.flatMap((p) => p.metrics);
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
