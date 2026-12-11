import { brandVariants } from "./p2-arabic.js";
import { ctrAt } from "./p2-growth.js";
import { toCsv } from "./roadmap.js";

/** Keyword explorer / domain overview / gap (plan §2Z K1-K3). Versioned: change a definition => bump. */
export const KEYWORD_INTEL_VERSION = "kw-intel-v1";
export const TRAFFIC_METHODOLOGY = "Estimated visits per month = sum over ranked keywords of provider search volume x click-through rate at the ranking position (curve ctr-curve-v1). A model, not measured traffic.";

export const MARKETS = [
  { code: "AE", name: { en: "United Arab Emirates", ar: "الإمارات" }, location: 2784 }, { code: "SA", name: { en: "Saudi Arabia", ar: "السعودية" }, location: 2682 },
  { code: "QA", name: { en: "Qatar", ar: "قطر" }, location: 2634 }, { code: "KW", name: { en: "Kuwait", ar: "الكويت" }, location: 2414 },
  { code: "OM", name: { en: "Oman", ar: "عُمان" }, location: 2512 }, { code: "BH", name: { en: "Bahrain", ar: "البحرين" }, location: 2048 },
  { code: "EG", name: { en: "Egypt", ar: "مصر" }, location: 2818 }, { code: "US", name: { en: "United States", ar: "الولايات المتحدة" }, location: 2840 },
  { code: "UK", name: { en: "United Kingdom", ar: "المملكة المتحدة" }, location: 2826 },
] as const;
export type MarketCode = (typeof MARKETS)[number]["code"];
export const marketOf = (code: string) => MARKETS.find((m) => m.code === code.toUpperCase()) ?? null;

export type Intent = "informational" | "navigational" | "commercial" | "transactional";
export type IdeaKind = "idea" | "related" | "question";
/** Every metric is the provider's estimate; a metric the provider did not send is null, never 0. */
export interface KeywordIdea { keyword: string; kind: IdeaKind; volume: number | null; kd: number | null; intent: Intent | null; cpc: number | null; trend: (number | null)[] | null; serpFeatures: string[]; via?: string }
export interface RankedKeyword { keyword: string; position: number; url: string | null; volume: number | null; kd: number | null; cpc: number | null; intent: Intent | null }
export interface CompetitorDomain { domain: string; sharedKeywords: number; avgPosition: number | null; estimatedTraffic: number | null }

export const QUESTION_RE = /^(how|what|why|when|where|who|which|is|are|can|does|do|should|will|ما|ماذا|كيف|لماذا|متى|أين|هل|من)(?:\s|$)/i;
export const isQuestion = (k: string) => QUESTION_RE.test(k.trim());

/** Seed spellings to query: the seed plus up to 2 transliteration variants (Arabic <-> Latin). Variants are labelled so results show where they came from. */
export function seedVariants(seed: string, withVariants: boolean): { text: string; via: string | null }[] {
  const s = seed.trim().replace(/\s+/g, " ");
  if (!s) return [];
  const out: { text: string; via: string | null }[] = [{ text: s, via: null }];
  if (withVariants) for (const v of brandVariants(s).filter((x) => x.script === "transliterated").slice(0, 2)) out.push({ text: v.alias, via: v.alias });
  return out;
}

/** Merge ideas from several seed spellings; same keyword keeps the entry with a volume, else the first. */
export function mergeIdeas(lists: KeywordIdea[][]): KeywordIdea[] {
  const m = new Map<string, KeywordIdea>();
  for (const l of lists) for (const i of l) { const k = i.keyword.toLowerCase(); const c = m.get(k); if (!c || (c.volume === null && i.volume !== null)) m.set(k, i); }
  return [...m.values()];
}

export interface IdeaFilters { minVolume?: number; maxVolume?: number; minKd?: number; maxKd?: number; intents?: Intent[]; kinds?: IdeaKind[]; minWords?: number; maxWords?: number; include?: string[]; exclude?: string[]; minCpc?: number; maxCpc?: number; serpFeature?: string; trend?: "rising" | "falling" }
const words = (k: string) => k.trim().split(/\s+/).length;
/** Trend direction from the monthly series: compares the average of the last 3 known months with the 3 before; null when too few points. */
export function trendDirection(t: (number | null)[] | null): "rising" | "falling" | "flat" | null {
  const v = (t ?? []).filter((x): x is number => x !== null);
  if (v.length < 6) return null;
  const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const recent = avg(v.slice(-3)), before = avg(v.slice(-6, -3));
  if (before === 0) return recent > 0 ? "rising" : "flat";
  const d = (recent - before) / before;
  return d > 0.15 ? "rising" : d < -0.15 ? "falling" : "flat";
}
/** A filter on a metric never matches a missing value (missing is not 0). */
export function filterIdeas(ideas: KeywordIdea[], f: IdeaFilters): KeywordIdea[] {
  const inR = (v: number | null, lo?: number, hi?: number) => (lo === undefined && hi === undefined) || (v !== null && (lo === undefined || v >= lo) && (hi === undefined || v <= hi));
  const inc = (f.include ?? []).map((x) => x.toLowerCase()).filter(Boolean), exc = (f.exclude ?? []).map((x) => x.toLowerCase()).filter(Boolean);
  return ideas.filter((i) => {
    const k = i.keyword.toLowerCase(), w = words(i.keyword);
    return inR(i.volume, f.minVolume, f.maxVolume) && inR(i.kd, f.minKd, f.maxKd) && inR(i.cpc, f.minCpc, f.maxCpc)
      && (!f.intents?.length || (i.intent !== null && f.intents.includes(i.intent))) && (!f.kinds?.length || f.kinds.includes(i.kind))
      && (f.minWords === undefined || w >= f.minWords) && (f.maxWords === undefined || w <= f.maxWords)
      && inc.every((x) => k.includes(x)) && !exc.some((x) => k.includes(x))
      && (!f.serpFeature || i.serpFeatures.includes(f.serpFeature)) && (!f.trend || trendDirection(i.trend) === f.trend);
  });
}

export const ideasCsv = (ideas: KeywordIdea[]) => ideas.length ? toCsv(ideas.map((i) => ({ keyword: i.keyword, type: i.kind, volume: i.volume ?? "", difficulty: i.kd ?? "", intent: i.intent ?? "", cpc: i.cpc ?? "", serp_features: i.serpFeatures.join(" | "), info_class: "estimated" }))) : "keyword,type,volume,difficulty,intent,cpc,serp_features,info_class\r\n";
export const rankedCsv = (rows: RankedKeyword[]) => rows.length ? toCsv(rows.map((r) => ({ keyword: r.keyword, position: r.position, url: r.url ?? "", volume: r.volume ?? "", difficulty: r.kd ?? "", intent: r.intent ?? "", info_class: "estimated" }))) : "keyword,position,url,volume,difficulty,intent,info_class\r\n";

export interface TopPage { url: string; keywords: number; estimatedTraffic: number | null }
export interface DomainOverview { keywords: number; trafficEstimate: number | null; methodology: string; topPages: TopPage[]; positions: { top3: number; top10: number; top20: number; rest: number } }
/** Estimated traffic only counts keywords with a known volume; if none has one the estimate is null, not 0. */
export function domainOverview(rows: RankedKeyword[]): DomainOverview {
  const traffic = (r: RankedKeyword) => (r.volume === null ? null : r.volume * ctrAt(r.position));
  const sum = (a: (number | null)[]) => { const k = a.filter((x): x is number => x !== null); return k.length ? Math.round(k.reduce((s, x) => s + x, 0)) : null; };
  const pages = new Map<string, { keywords: number; t: (number | null)[] }>();
  for (const r of rows) if (r.url) { const p = pages.get(r.url) ?? { keywords: 0, t: [] }; p.keywords++; p.t.push(traffic(r)); pages.set(r.url, p); }
  return {
    keywords: rows.length, trafficEstimate: sum(rows.map(traffic)), methodology: TRAFFIC_METHODOLOGY,
    topPages: [...pages.entries()].map(([url, p]) => ({ url, keywords: p.keywords, estimatedTraffic: sum(p.t) })).sort((a, b) => (b.estimatedTraffic ?? -1) - (a.estimatedTraffic ?? -1) || b.keywords - a.keywords).slice(0, 20),
    positions: { top3: rows.filter((r) => r.position <= 3).length, top10: rows.filter((r) => r.position > 3 && r.position <= 10).length, top20: rows.filter((r) => r.position > 10 && r.position <= 20).length, rest: rows.filter((r) => r.position > 20).length },
  };
}

export type GapView = "missing" | "weak" | "strong" | "shared";
export interface GapRow { keyword: string; volume: number | null; kd: number | null; intent: Intent | null; you: number | null; rivals: Record<string, number | null>; best: number | null; view: GapView }
export const MAX_RIVALS = 4;
/** missing = a rival ranks (top 100) and you do not; weak = you rank below a rival (you >10 or a rival is 5+ places ahead); strong = you are 5+ places ahead of the best rival (or you are top 10 and they are not); shared = both rank, none of the above. */
export function keywordGap(you: RankedKeyword[], rivals: Record<string, RankedKeyword[]>): GapRow[] {
  const names = Object.keys(rivals).slice(0, MAX_RIVALS);
  const mine = new Map(you.map((r) => [r.keyword.toLowerCase(), r]));
  const theirs = names.map((n) => new Map(rivals[n]!.map((r) => [r.keyword.toLowerCase(), r])));
  const keys = new Set<string>([...mine.keys(), ...theirs.flatMap((m) => [...m.keys()])]);
  const out: GapRow[] = [];
  for (const k of keys) {
    const me = mine.get(k) ?? null, rs = theirs.map((m) => m.get(k) ?? null), any = rs.filter((x): x is RankedKeyword => x !== null);
    const meta = me ?? any[0]!;
    const bestRival = any.length ? Math.min(...any.map((x) => x.position)) : null;
    let view: GapView;
    if (!me) view = "missing";
    else if (!any.length) continue;               // only you rank: not a gap row
    else if ((me.position > 10 && bestRival! < me.position) || me.position - bestRival! >= 5) view = "weak";
    else if (bestRival! - me.position >= 5 || (me.position <= 10 && bestRival! > 10)) view = "strong";
    else view = "shared";
    out.push({ keyword: meta.keyword, volume: meta.volume, kd: meta.kd, intent: meta.intent, you: me?.position ?? null, rivals: Object.fromEntries(names.map((n, i) => [n, rs[i]?.position ?? null])), best: bestRival, view });
  }
  return out.sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.keyword.localeCompare(b.keyword));
}
export const gapCsv = (rows: GapRow[], names: string[]) => rows.length ? toCsv(rows.map((r) => ({ keyword: r.keyword, view: r.view, volume: r.volume ?? "", difficulty: r.kd ?? "", you: r.you ?? "", ...Object.fromEntries(names.map((n) => [n, r.rivals[n] ?? ""])), info_class: "estimated" }))) : "";
