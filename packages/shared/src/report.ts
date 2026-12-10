/**
 * Five-pillar client report + monthly summary (report-v4: docs/PILLARS.md). Pure functions: the API gathers numbers from stored observations,
 * this module shapes them. A metric with no data is value null (never 0). Every summary claim names the metric ids it rests on,
 * and an LLM-written claim is dropped unless every number in it can be traced to those metrics.
 */
export const REPORT_VERSION = "report-v4";
/** Plan §2G pillars, in order. "Work delivered" is a separate section, not a pillar. */
export type PillarKey = "win_search" | "map_prompts" | "answer_clearly" | "prove_expertise" | "earn_mentions" | "context" | "delivery";
export type ReportInfoClass = "observed" | "connected" | "derived" | "estimated" | "generated";

export interface ReportMetric { id: string; label: string; value: number | null; previous: number | null; unit: "count" | "ratio"; infoClass: ReportInfoClass; source: string; denominator?: number | null; lowerIsBetter?: boolean }
export interface ReportPillar { key: PillarKey; title: string; metrics: ReportMetric[] }
export interface MonthlyReport { version: string; month: string; pillars: ReportPillar[]; context: ReportPillar; delivery: ReportPillar }

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Raw numbers for one window (and the one before it, where history exists). null = no data, never 0. */
export interface MonthInput {
  month: string;                                                    // YYYY-MM or a label
  search: { clicks: number | null; clicksPrev: number | null; impressions: number | null; impressionsPrev: number | null; avgPosition: number | null; avgPositionPrev: number | null; keywordsTracked: number | null; keywordsTop3: number | null; keywordsTop10: number | null; bofuGaps: number | null; alternativesGaps: number | null };
  prompts: { tracked: number | null; conversationalQueries: number | null; journeyCells: number | null; aiVolume: number | null };
  answer: { questionHeadingsMissing: number | null; answerTooLong: number | null; summaryMissing: number | null; tableImages: number | null; dateMismatch: number | null; schemaInvalid: number | null; aeoQuestions: number | null; paaOwn: number | null; snippetOwn: number | null; aioCitesOwn: number | null };
  expertise: { authorMissing: number | null; policyPagesMissing: number | null; orgSchemaMissing: number | null; dataPages: number | null; examplePages: number | null; factFlags: number | null };
  mentions: { answers: number | null; mentionRate: number | null; mentionRatePrev: number | null; citationRate: number | null; bySurface: { surface: string; mentionRate: number; citationRate: number; answers: number }[]; ownCitationShare: number | null; newDomains: number | null; lostDomains: number | null; unlinkedMentions: number | null };
  context: { sessions: number | null; aiSessions: number | null; keyEvents: number | null; aiKeyEvents: number | null; revenue: number | null; aiRevenue: number | null };
  delivery: { actionsCreated: number | null; actionsVerified: number | null; actionsOpen: number | null };
}

const M = (id: string, label: string, value: unknown, o: Partial<ReportMetric> & { source: string; infoClass: ReportInfoClass }): ReportMetric =>
  ({ id, label, value: n(value), previous: n(o.previous), unit: "count", ...o });

/** docs/PILLARS.md (plan §2G), in order. Traffic and conversions are context for the journey view, not a pillar; work delivered is its own section. */
export function buildReport(i: MonthInput): MonthlyReport {
  const crawler = { source: "crawler", infoClass: "observed" as const, lowerIsBetter: true };
  const gsc = { source: "Google Search Console", infoClass: "connected" as const };
  const ga4 = { source: "Google Analytics 4", infoClass: "connected" as const };
  const ans = i.answer, ex = i.expertise, mn = i.mentions;
  const aeo = (id: string, label: string, v: number | null) => M(id, label, v, { denominator: ans.aeoQuestions, source: "rank tracking (stored SERPs)", infoClass: "observed" });
  const surfaces = mn.bySurface.flatMap((s) => [
    { ...M(`ai.mention_rate.${s.surface}`, `Mention rate on ${s.surface}`, s.mentionRate, { source: "AI answer sampling", infoClass: "observed", denominator: s.answers }), unit: "ratio" as const },
    { ...M(`ai.citation_rate.${s.surface}`, `Citation rate on ${s.surface}`, s.citationRate, { source: "AI answer sampling", infoClass: "observed", denominator: s.answers }), unit: "ratio" as const },
  ]);
  return {
    version: REPORT_VERSION, month: i.month,
    pillars: [
      { key: "win_search", title: "Win search", metrics: [
        M("search.clicks", "Search clicks", i.search.clicks, { previous: i.search.clicksPrev, ...gsc }),
        M("search.impressions", "Search impressions", i.search.impressions, { previous: i.search.impressionsPrev, ...gsc }),
        M("search.avg_position", "Average position (mean of daily averages)", i.search.avgPosition, { previous: i.search.avgPositionPrev, lowerIsBetter: true, ...gsc }),
        M("search.keywords_top3", "Tracked keywords in the top 3", i.search.keywordsTop3, { denominator: i.search.keywordsTracked, source: "rank tracking", infoClass: "observed" }),
        M("search.keywords_top10", "Tracked keywords in the top 10", i.search.keywordsTop10, { denominator: i.search.keywordsTracked, source: "rank tracking", infoClass: "observed" }),
        M("search.bofu_gaps", "Bottom-of-funnel keywords with no top-10 page", i.search.bofuGaps, { source: "rank tracking", infoClass: "observed", lowerIsBetter: true }),
        M("search.alternatives_gaps", "“Alternatives” keywords with no top-10 page", i.search.alternativesGaps, { source: "rank tracking", infoClass: "observed", lowerIsBetter: true }),
      ] },
      { key: "map_prompts", title: "Map prompts", metrics: [
        M("prompts.tracked", "AI prompts you track", i.prompts.tracked, { source: "DDSEO prompt cohorts", infoClass: "observed" }),
        M("prompts.conversational_queries", "Prompt research candidates (question-style searches)", i.prompts.conversationalQueries, gsc),
        M("prompts.journey_cells", "Buyer-journey stages covered by your prompts", i.prompts.journeyCells, { denominator: 3, source: "DDSEO prompt cohorts", infoClass: "observed" }),
        M("prompts.ai_volume", "AI search volume of researched keywords (provider estimate)", i.prompts.aiVolume, { source: "DataForSEO AI keyword data", infoClass: "estimated" }),
        M("ai.answers", "AI answers collected", mn.answers, { source: "AI answer sampling", infoClass: "observed" }),
      ] },
      { key: "answer_clearly", title: "Answer clearly", metrics: [
        M("answer.question_headings_missing", "Article pages with no question-style headings", ans.questionHeadingsMissing, crawler),
        M("answer.answer_too_long", "Pages whose first answer is too long to quote", ans.answerTooLong, crawler),
        M("answer.summary_missing", "Article pages with no summary block", ans.summaryMissing, crawler),
        M("answer.table_images", "Pages showing a comparison table as an image", ans.tableImages, crawler),
        M("answer.date_mismatch", "Pages whose visible date disagrees with the markup", ans.dateMismatch, crawler),
        M("answer.schema_invalid", "Pages with invalid structured data", ans.schemaInvalid, crawler),
        aeo("aeo.paa_own", "Question searches where you appear in People Also Ask", ans.paaOwn),
        aeo("aeo.snippet_own", "Question searches where you hold the featured snippet", ans.snippetOwn),
        aeo("aeo.aio_cites_own", "Question searches where an AI Overview cites you", ans.aioCitesOwn),
      ] },
      { key: "prove_expertise", title: "Prove expertise", metrics: [
        M("expertise.author_missing", "Article pages with no author shown", ex.authorMissing, crawler),
        M("expertise.policy_pages_missing", "Sites missing about / contact / privacy pages", ex.policyPagesMissing, crawler),
        M("expertise.org_schema_missing", "Pages missing organisation markup", ex.orgSchemaMissing, crawler),
        M("expertise.data_pages", "Pages with original data (tables)", ex.dataPages, { source: "crawler", infoClass: "observed" }),
        M("expertise.example_pages", "Case study, portfolio and testimonial pages", ex.examplePages, { source: "crawler", infoClass: "observed" }),
        M("expertise.fact_flags", "AI answers that contradict your confirmed brand facts", ex.factFlags, { source: "AI answer sampling + brand facts", infoClass: "generated", lowerIsBetter: true }),
      ] },
      { key: "earn_mentions", title: "Earn mentions", metrics: [
        { ...M("ai.mention_rate", "Share of AI answers that mention your brand", mn.mentionRate, { previous: mn.mentionRatePrev, source: "AI answer sampling", infoClass: "observed", denominator: mn.answers }), unit: "ratio" },
        { ...M("ai.citation_rate", "Share of AI answers that cite your site", mn.citationRate, { source: "AI answer sampling", infoClass: "observed", denominator: mn.answers }), unit: "ratio" },
        ...surfaces,
        { ...M("ai.own_citation_share", "Your share of all sources cited in AI answers", mn.ownCitationShare, { source: "AI answer sampling", infoClass: "observed" }), unit: "ratio" },
        M("links.new_domains", "New referring domains since the previous snapshot", mn.newDomains, { source: "DataForSEO Backlinks (estimate)", infoClass: "estimated" }),
        M("links.lost_domains", "Lost referring domains since the previous snapshot", mn.lostDomains, { source: "DataForSEO Backlinks (estimate)", infoClass: "estimated", lowerIsBetter: true }),
        M("mentions.unlinked", "Unlinked brand mentions found", mn.unlinkedMentions, { source: "DataForSEO Content Analysis (estimate)", infoClass: "estimated" }),
      ] },
    ],
    context: { key: "context", title: "Traffic and conversions (context)", metrics: [
      M("traffic.sessions", "Sessions", i.context.sessions, ga4),
      M("traffic.ai_sessions", "Sessions from AI assistants", i.context.aiSessions, ga4),
      M("traffic.key_events", "Key events (leads)", i.context.keyEvents, ga4),
      M("traffic.ai_key_events", "Key events from AI assistants", i.context.aiKeyEvents, ga4),
      M("traffic.revenue", "Revenue (as recorded in GA4)", i.context.revenue, ga4),
      M("traffic.ai_revenue", "Revenue from AI assistants", i.context.aiRevenue, ga4),
    ] },
    delivery: { key: "delivery", title: "Work delivered", metrics: [
      M("delivery.created", "Actions created", i.delivery.actionsCreated, { source: "DDSEO actions", infoClass: "observed" }),
      M("delivery.verified", "Fixes verified by re-crawl", i.delivery.actionsVerified, { source: "DDSEO validations", infoClass: "observed" }),
      M("delivery.open", "Actions still open", i.delivery.actionsOpen, { source: "DDSEO actions", infoClass: "observed", lowerIsBetter: true }),
    ] },
  };
}

export const allMetrics = (r: MonthlyReport) => [...r.pillars, r.context, r.delivery].flatMap((p) => p.metrics);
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
