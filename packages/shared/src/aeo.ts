import { classifyPlatform, type PlatformType } from "./platforms.js";

/** Minimal SERP item shape (matches providers' SerpItem). Feature blocks carry `sources`. */
export interface SerpEvidenceItem { rank: number; url: string; domain: string; type: string; title?: string; sources?: { url: string; domain: string }[] }

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
const isOwn = (domain: string, own: string) => { const d = bare(domain), o = bare(own); return d === o || d.endsWith(`.${o}`); };

export interface QuestionSerp { question: string; items: SerpEvidenceItem[] }
export interface Fraction { numerator: number; denominator: number }

/** Answer visibility for a cohort of questions: each measure is a numerator/denominator over questions with a usable SERP (failed SERPs are excluded, not counted as misses). */
export function aeoVisibility(serps: QuestionSerp[], ownHost: string) {
  const f = (n: number): Fraction => ({ numerator: n, denominator: serps.length });
  const has = (s: QuestionSerp, type: string) => s.items.some((i) => i.type === type);
  const cites = (s: QuestionSerp, type: string) => s.items.some((i) => i.type === type && (i.sources ?? []).some((r) => isOwn(r.domain, ownHost)));
  const snippetOwn = (s: QuestionSerp) => s.items.some((i) => i.type === "featured_snippet" && isOwn(i.domain, ownHost));
  return {
    questions: serps.length,
    paaPresent: f(serps.filter((s) => has(s, "people_also_ask")).length),
    paaOwn: f(serps.filter((s) => cites(s, "people_also_ask")).length),
    featuredSnippetPresent: f(serps.filter((s) => has(s, "featured_snippet")).length),
    featuredSnippetOwn: f(serps.filter(snippetOwn).length),
    aiOverviewPresent: f(serps.filter((s) => has(s, "ai_overview")).length),
    aiOverviewCitesOwn: f(serps.filter((s) => cites(s, "ai_overview")).length),
  };
}

/** PAA questions seen in stored SERPs (deduped, with how many SERPs showed each). */
export function paaQuestions(serps: QuestionSerp[]): { question: string; seenIn: number }[] {
  const c = new Map<string, number>();
  for (const s of serps) for (const q of new Set(s.items.filter((i) => i.type === "people_also_ask" && i.title).map((i) => i.title!.trim()))) c.set(q, (c.get(q) ?? 0) + 1);
  return [...c].map(([question, seenIn]) => ({ question, seenIn })).sort((a, b) => b.seenIn - a.seenIn || a.question.localeCompare(b.question));
}

export interface GscQuery { query: string; impressions: number; clicks: number }

/** Zero-click exposure: queries with many impressions and a low CTR whose SERP shows an AI Overview or featured snippet. CTR is clicks/impressions from GSC (connected). */
export function zeroClickExposure(queries: GscQuery[], serpByQuery: Map<string, SerpEvidenceItem[]>, o: { minImpressions?: number; maxCtr?: number } = {}) {
  const minI = o.minImpressions ?? 100, maxCtr = o.maxCtr ?? 0.02;
  return queries.flatMap((q) => {
    const items = serpByQuery.get(q.query);
    if (!items || q.impressions < minI) return [];
    const ctr = q.clicks / q.impressions;
    const features = ["ai_overview", "featured_snippet"].filter((t) => items.some((i) => i.type === t));
    return ctr <= maxCtr && features.length ? [{ query: q.query, impressions: q.impressions, ctr, features }] : [];
  }).sort((a, b) => b.impressions - a.impressions);
}

export interface Ownership { owned: string; competitors: string[] }

/** Share of the top-10 organic results per keyword set: owned / competitor / third-party platform type / other. */
export function topTenShare(serps: { keyword: string; items: SerpEvidenceItem[] }[], own: Ownership) {
  const counts: Record<string, number> = { owned: 0, competitor: 0, other: 0 };
  let total = 0;
  for (const s of serps) for (const i of s.items.filter((x) => x.type === "organic" && x.rank <= 10)) {
    total++;
    if (isOwn(i.domain, own.owned)) counts.owned!++;
    else if (own.competitors.some((c) => isOwn(i.domain, c))) counts.competitor!++;
    else { const p = classifyPlatform(i.domain); const k: PlatformType | "other" = p?.type ?? "other"; counts[k] = (counts[k] ?? 0) + 1; }
  }
  return { total, counts, share: total === 0 ? null : Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / total])) };
}

/** Competitor intelligence v1 (same market/date SERPs): per competitor, in how many tracked keywords it ranks top-10, and how many of those we also rank in. */
export function competitorIntel(serps: { keyword: string; items: SerpEvidenceItem[] }[], own: Ownership) {
  const top = (items: SerpEvidenceItem[], domain: string) => items.some((i) => i.type === "organic" && i.rank <= 10 && isOwn(i.domain, domain));
  const total = serps.length;
  const ownKeywords = serps.filter((s) => top(s.items, own.owned)).length;
  return {
    keywords: total,
    ownRanking: { numerator: ownKeywords, denominator: total },
    competitors: own.competitors.map((c) => {
      const theirs = serps.filter((s) => top(s.items, c));
      return { domain: c, ranking: { numerator: theirs.length, denominator: total }, overlap: theirs.filter((s) => top(s.items, own.owned)).length, theyOnly: theirs.filter((s) => !top(s.items, own.owned)).map((s) => s.keyword).sort() };
    }),
  };
}

const BOFU = /(\balternatives?\b|\bvs\.?\b|\bversus\b|\bcompare\b|\bcomparison\b|\bbest\b|\bpricing\b|\bcost\b|بدائل|مقارنة|أفضل|سعر)/i;

/** Bottom-of-funnel keywords ('X alternatives', 'X vs Y', 'best ...', pricing) where our site has no top-10 page. A keyword with no rank check is not a gap (unknown). */
export function bofuGaps(rows: { keyword: string; checked: boolean; ownRank: number | null }[]): { keyword: string; kind: "alternatives" | "versus" | "best" | "pricing" }[] {
  return rows.filter((r) => r.checked && (r.ownRank === null || r.ownRank > 10) && BOFU.test(r.keyword)).map((r) => ({
    keyword: r.keyword,
    kind: /alternatives?|بدائل/i.test(r.keyword) ? "alternatives" as const : /\bvs\.?\b|versus|مقارنة|compare|comparison/i.test(r.keyword) ? "versus" as const : /pricing|cost|سعر/i.test(r.keyword) ? "pricing" as const : "best" as const,
  })).sort((a, b) => a.keyword.localeCompare(b.keyword));
}
