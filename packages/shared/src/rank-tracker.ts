// Rank tracker upgrades (plan 2Z K4): history, distribution, share of voice, SERP-feature ownership, ranking-URL changes. Pure helpers; inputs are stored observations.
import { ctrAt } from "./p2-growth.js";

export const RANK_TRACKER_VERSION = "rank-tracker-v1";
export const SOV_METHODOLOGY = "Estimated, not measured. Share of voice = sum over tracked keywords of the click-through rate at each domain's best organic position among the stored top-10 results (curve ctr-curve-v1), divided by the same sum for you and the competitors you added. Only keywords with a stored result count; it is not traffic.";

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
export const isOwnDomain = (domain: string, own: string) => { const d = bare(domain), o = bare(own); return !!d && (d === o || d.endsWith(`.${o}`)); };

export interface StoredItem { rank: number; url?: string; domain?: string; type: string; title?: string; channel?: string; sources?: { url: string; domain: string }[] }

/** Buckets for ok observations only. rank null = checked, not in the top `depth` (kept apart from "no data": callers pass only ok rows). */
export function positionBuckets(ranks: (number | null)[]): { top3: number; p4_10: number; p11_20: number; p21_100: number; outside: number; total: number } {
  const b = { top3: 0, p4_10: 0, p11_20: 0, p21_100: 0, outside: 0, total: ranks.length };
  for (const r of ranks) {
    if (r === null || r > 100) b.outside++;
    else if (r <= 3) b.top3++;
    else if (r <= 10) b.p4_10++;
    else if (r <= 20) b.p11_20++;
    else b.p21_100++;
  }
  return b;
}

export interface SovRow { keyword: string; items: StoredItem[] }
/** CTR-weighted share among you + the competitors you named. Returns null when no keyword has a stored result (never 0). */
export function shareOfVoice(rows: SovRow[], own: string, competitors: string[]): { domain: string; own: boolean; share: number; keywords: number }[] | null {
  const doms = [{ domain: bare(own), own: true }, ...competitors.map((c) => ({ domain: bare(c), own: false }))];
  const score = new Map(doms.map((d) => [d.domain, 0])), kws = new Map(doms.map((d) => [d.domain, 0]));
  let used = 0;
  for (const r of rows) {
    const organic = r.items.filter((i) => i.type === "organic" && i.domain && i.rank <= 10);
    if (!organic.length) continue;
    used++;
    for (const d of doms) {
      const best = organic.filter((i) => isOwnDomain(i.domain!, d.domain)).sort((a, b) => a.rank - b.rank)[0];
      if (best) { score.set(d.domain, score.get(d.domain)! + ctrAt(best.rank)); kws.set(d.domain, kws.get(d.domain)! + 1); }
    }
  }
  if (!used) return null;
  const total = [...score.values()].reduce((a, b) => a + b, 0);
  return doms.map((d) => ({ domain: d.domain, own: d.own, share: total > 0 ? score.get(d.domain)! / total : 0, keywords: kws.get(d.domain)! }));
}

export const FEATURE_TYPES = ["ai_overview", "people_also_ask", "featured_snippet", "video", "local_pack", "images", "shopping"] as const;
/** Per SERP feature: on how many tracked keywords it appears and on how many of those you are in it (own domain as result or cited source). */
export function featureOwnership(rows: SovRow[], own: string): { feature: string; present: number; ownIn: number; of: number }[] {
  const out = new Map<string, { present: number; ownIn: number }>();
  for (const r of rows) {
    const seen = new Map<string, boolean>();
    for (const i of r.items) {
      if (i.type === "organic") continue;
      const mine = (!!i.domain && isOwnDomain(i.domain, own)) || (i.sources ?? []).some((s) => isOwnDomain(s.domain, own));
      seen.set(i.type, (seen.get(i.type) ?? false) || mine);
    }
    for (const [type, mine] of seen) { const e = out.get(type) ?? { present: 0, ownIn: 0 }; e.present++; if (mine) e.ownIn++; out.set(type, e); }
  }
  return [...out].map(([feature, v]) => ({ feature, ...v, of: rows.length })).sort((a, b) => b.present - a.present || a.feature.localeCompare(b.feature));
}

export interface UrlPoint { keyword: string; at: string; url: string | null }
/** The ranking page changed between two consecutive ok checks (both ranking). Moving in or out of the results is a drop/gain, not a URL change. */
export function rankUrlChanges(points: UrlPoint[]): { keyword: string; from: string; to: string; at: string }[] {
  const by = new Map<string, UrlPoint[]>();
  for (const p of points) by.set(p.keyword, [...(by.get(p.keyword) ?? []), p]);
  const out: { keyword: string; from: string; to: string; at: string }[] = [];
  for (const [keyword, list] of by) {
    const s = [...list].sort((a, b) => a.at.localeCompare(b.at));
    for (let i = 1; i < s.length; i++) if (s[i - 1]!.url && s[i]!.url && s[i - 1]!.url !== s[i]!.url) out.push({ keyword, from: s[i - 1]!.url!, to: s[i]!.url!, at: s[i]!.at });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export const ENGINE_FLAG = (engine: string) => `DDSEO_ENGINE_${engine.toUpperCase()}`;
/** Google is always on. Every other engine (Bing, Yahoo, Yandex, Baidu, YouTube) is off until DDSEO_ENGINE_<NAME>=on. */
export function engineEnabled(engine: string, env: Record<string, string | undefined> = process.env): boolean {
  if (engine === "google") return true;
  return ["on", "1", "true"].includes((env[ENGINE_FLAG(engine)] ?? "").toLowerCase());
}

/** Where one tracked variant is stored. The classic Google/desktop/market-country/no-city check keeps subject_type keyword_rank with the plain keyword (every older reader keeps working); any other variant is keyword_rank_variant with a composite id. */
export function rankSubject(o: { text: string; engine: string; device: string; country: string; city?: string | null; marketCountry: string }): { type: "keyword_rank" | "keyword_rank_variant"; id: string } {
  const primary = o.engine === "google" && o.device === "desktop" && !o.city && o.country === o.marketCountry;
  return primary ? { type: "keyword_rank", id: o.text } : { type: "keyword_rank_variant", id: `${o.text}||${o.engine}|${o.device}|${o.country}|${o.city ?? ""}` };
}
