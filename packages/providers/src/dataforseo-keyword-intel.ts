import type { CompetitorDomain, Intent, KeywordIdea, RankedKeyword } from "@ddseo/shared";
import { isQuestion } from "@ddseo/shared";
import { call, type DfsAuth } from "./dataforseo-labs.js";
import type { ProviderResult } from "./index.js";

type Fetch = typeof fetch;
export interface IntelQuery { locationCode: number; languageCode: string; limit?: number }
/** Injected into the API so tests and no-key environments never reach the provider. `sample` = recorded fixtures: results must be shown with a "Sample data" badge. */
export interface KeywordIntel {
  sample: boolean;
  ideas(q: IntelQuery & { seed: string }): Promise<ProviderResult<KeywordIdea[]>>;
  ranked(q: IntelQuery & { domain: string }): Promise<ProviderResult<RankedKeyword[]>>;
  competitors(q: IntelQuery & { domain: string }): Promise<ProviderResult<CompetitorDomain[]>>;
}
/** provider_contracts endpoints and the price estimate reserved before each call (USD; settled with the real cost). */
export const INTEL_ENDPOINT = { ideas: "labs_keyword_ideas", ranked: "labs_ranked_keywords", competitors: "labs_competitors" } as const;
export const INTEL_EST_USD = 0.02;

const INTENTS = new Set(["informational", "navigational", "commercial", "transactional"]);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const intent = (v: unknown): Intent | null => (typeof v === "string" && INTENTS.has(v) ? (v as Intent) : null);
const bare = (d: string) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

/** Pure: Labs item (keyword_ideas / keyword_suggestions / related) -> idea. Missing metrics stay null. */
export function normaliseIdea(raw: Record<string, any>): KeywordIdea | null {
  const i = raw.keyword_data ?? raw;
  const keyword = typeof i.keyword === "string" ? i.keyword.trim() : "";
  if (!keyword) return null;
  const ms = Array.isArray(i.keyword_info?.monthly_searches) ? (i.keyword_info.monthly_searches as { year: number; month: number; search_volume?: number | null }[]).slice().sort((a, b) => a.year - b.year || a.month - b.month).map((m) => num(m.search_volume)) : null;
  return { keyword, kind: isQuestion(keyword) ? "question" : "idea", volume: num(i.keyword_info?.search_volume), kd: num(i.keyword_properties?.keyword_difficulty), intent: intent(i.search_intent_info?.main_intent), cpc: num(i.keyword_info?.cpc), trend: ms && ms.length ? ms : null, serpFeatures: Array.isArray(i.serp_info?.serp_item_types) ? (i.serp_info.serp_item_types as unknown[]).map(String).filter((t) => t !== "organic") : [] };
}
export function normaliseRanked(raw: Record<string, any>): RankedKeyword | null {
  const k = raw.keyword_data, s = raw.ranked_serp_element?.serp_item;
  const keyword = typeof k?.keyword === "string" ? k.keyword.trim() : "", position = num(s?.rank_absolute);
  if (!keyword || position === null || position < 1) return null;
  return { keyword, position, url: typeof s?.url === "string" ? s.url : null, volume: num(k.keyword_info?.search_volume), kd: num(k.keyword_properties?.keyword_difficulty), cpc: num(k.keyword_info?.cpc), intent: intent(k.search_intent_info?.main_intent) };
}
export function normaliseCompetitor(i: Record<string, any>): CompetitorDomain | null {
  const domain = typeof i.domain === "string" ? bare(i.domain) : "";
  if (!domain) return null;
  const etv = num(i.metrics?.organic?.etv);
  return { domain, sharedKeywords: num(i.intersections) ?? 0, avgPosition: num(i.avg_position), estimatedTraffic: etv === null ? null : Math.round(etv) };
}

const items = (r: any): Record<string, any>[] => (Array.isArray(r?.items) ? r.items : []);
const list = <T>(a: (T | null)[]): T[] | null => { const o = a.filter((x): x is T => x !== null); return o.length ? o : null; };

/** Live DataForSEO Labs implementation. Response field mappings are verified against live calls in chunk C6. */
export function dataforseoKeywordIntel(a: DfsAuth, f: Fetch = fetch): KeywordIntel {
  return {
    sample: false,
    ideas: (q) => call<KeywordIdea[]>(f, a, "/dataforseo_labs/google/keyword_ideas/live", [{ keywords: [q.seed], location_code: q.locationCode, language_code: q.languageCode, limit: q.limit ?? 100, include_serp_info: true }], (r) => list(items(r).map(normaliseIdea)), INTEL_ENDPOINT.ideas, "estimated", "DataForSEO Labs keyword ideas; volume, difficulty and CPC are provider estimates"),
    ranked: (q) => call<RankedKeyword[]>(f, a, "/dataforseo_labs/google/ranked_keywords/live", [{ target: bare(q.domain), location_code: q.locationCode, language_code: q.languageCode, limit: q.limit ?? 200, order_by: ["keyword_data.keyword_info.search_volume,desc"] }], (r) => list(items(r).map(normaliseRanked)), INTEL_ENDPOINT.ranked, "estimated", "DataForSEO Labs ranked keywords (top 100 organic positions); a provider estimate of what a domain ranks for"),
    competitors: (q) => call<CompetitorDomain[]>(f, a, "/dataforseo_labs/google/competitors_domain/live", [{ target: bare(q.domain), location_code: q.locationCode, language_code: q.languageCode, limit: q.limit ?? 20 }], (r) => list(items(r).map(normaliseCompetitor)), INTEL_ENDPOINT.competitors, "estimated", "DataForSEO Labs organic competitors by shared keywords"),
  };
}

// ---------------------------------------------------------------- recorded fixtures (no DFS keys yet)
const sampleResult = <T>(data: T | null, endpoint: string, methodology: string): ProviderResult<T> => ({ data, status: data ? "ok" : "no_data", infoClass: "estimated", source: "dataforseo", endpoint, method: "provider_labs", methodology: `${methodology} (sample data, not a live call)`, observedAt: new Date(), costUnits: 0, costUsd: 0, chargeRef: null });
const FX = {
  ideas: [
    ["seo dubai", 2400, 38, "commercial", 4.1, ["people_also_ask", "local_pack"]], ["seo agency dubai", 1900, 45, "transactional", 6.2, ["local_pack", "ai_overview"]], ["what is technical seo", null, null, "informational", null, ["featured_snippet"]],
    ["how much does seo cost in dubai", 320, 22, "informational", 3.3, ["people_also_ask"]], ["تحسين محركات البحث دبي", 720, 31, "commercial", 2.4, []], ["best seo tools", 3600, 61, "commercial", 7.8, ["people_also_ask"]],
  ] as [string, number | null, number | null, Intent, number | null, string[]][],
  ranked: [
    ["seo dubai", 4, "/seo-dubai", 2400, 38, 4.1, "commercial"], ["seo agency dubai", 12, "/agency", 1900, 45, 6.2, "transactional"], ["seo pricing", 2, "/pricing", null, null, null, null],
    ["تحسين محركات البحث", 7, "/ar", 5400, 52, 1.9, "informational"], ["best seo tools", 31, "/tools", 3600, 61, 7.8, "commercial"],
  ] as [string, number, string, number | null, number | null, number | null, Intent | null][],
};
/** Deterministic fixtures: a fake domain-specific shift keeps own/rival tables different so the gap views are exercised. */
export function sampleKeywordIntel(): KeywordIntel {
  const h = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return {
    sample: true,
    ideas: async (q) => sampleResult(FX.ideas.map(([keyword, volume, kd, it, cpc, serpFeatures], n): KeywordIdea => ({ keyword: n === 0 ? q.seed : keyword, kind: isQuestion(keyword) ? "question" : "idea", volume, kd, intent: it, cpc, trend: volume === null ? null : [0.8, 0.85, 0.9, 1, 1.1, 1.2].map((x) => Math.round(volume * x)), serpFeatures })), INTEL_ENDPOINT.ideas, "Recorded fixture of DataForSEO Labs keyword ideas"),
    ranked: async (q) => { const s = h(bare(q.domain)); return sampleResult(FX.ranked.filter((_, n) => (s + n) % 5 !== 0).map(([keyword, position, path, volume, kd, cpc, it]): RankedKeyword => ({ keyword, position: Math.max(1, Math.min(100, position + ((s + position) % 9) - 4)), url: `https://${bare(q.domain)}${path}`, volume, kd, cpc, intent: it })), INTEL_ENDPOINT.ranked, "Recorded fixture of DataForSEO Labs ranked keywords"); },
    competitors: async (q) => sampleResult([{ domain: "rival-one.test", sharedKeywords: 310, avgPosition: 14.2, estimatedTraffic: 5401 }, { domain: "rival-two.test", sharedKeywords: 120, avgPosition: 22.9, estimatedTraffic: null }].filter((c) => c.domain !== bare(q.domain)), INTEL_ENDPOINT.competitors, "Recorded fixture of DataForSEO Labs competitors"),
  };
}
export const keywordIntelFromEnv = (env = process.env): KeywordIntel => env.DFS_LOGIN && env.DFS_PASSWORD ? dataforseoKeywordIntel({ login: env.DFS_LOGIN, password: env.DFS_PASSWORD }) : sampleKeywordIntel();
