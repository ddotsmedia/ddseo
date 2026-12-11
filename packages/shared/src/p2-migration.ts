// Post-launch P2 (plan 2T): site migration assistant. Pure helpers, no I/O.

export interface MigPage { url: string; title?: string | null; h1?: string | null; simhash?: string | null; status?: number | null; canonical?: string | null; noindex?: boolean | null }
export type MapMethod = "same_path" | "path_similarity" | "title" | "content" | "none";
export interface MapRow { from: string; to: string | null; method: MapMethod; confidence: number; pathScore: number; titleScore: number | null; contentScore: number | null; ambiguous: boolean }

export const pathOf = (url: string) => { try { const u = new URL(url); return (u.pathname.replace(/\/+$/, "") || "/") + (u.search ?? ""); } catch { return url; } };
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
const jaccard = (a: string[], b: string[]) => { const A = new Set(a), B = new Set(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
/** 0..1 similarity of two URL paths: slugs split into words, plus a bonus for the same last segment. */
export function pathSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const sa = a.split("/").filter(Boolean), sb = b.split("/").filter(Boolean);
  const j = jaccard(words(a.replace(/\.[a-z0-9]{2,5}$/i, "")), words(b.replace(/\.[a-z0-9]{2,5}$/i, "")));
  const last = sa.at(-1)?.replace(/\.[a-z0-9]{2,5}$/i, ""), lastB = sb.at(-1)?.replace(/\.[a-z0-9]{2,5}$/i, "");
  return Math.min(1, j * 0.8 + (last && last === lastB ? 0.2 : 0));
}
export const titleSimilarity = (a?: string | null, b?: string | null): number | null => (a && b ? jaccard(words(a), words(b)) : null);
/** 64-bit simhash similarity: 1 - hamming/64. Null when either side has no fingerprint (never 0). */
export function simhashSimilarity(a?: string | null, b?: string | null): number | null {
  if (!a || !b || a.length !== b.length || !/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return null;
  let diff = 0n, x = BigInt("0x" + a) ^ BigInt("0x" + b);
  while (x) { diff += x & 1n; x >>= 1n; }
  return 1 - Number(diff) / (a.length * 4);
}

/**
 * Old -> new URL redirect map. Each old page takes the best new page by (1) identical path, (2) weighted path + title + content similarity.
 * confidence is the weighted score of the signals that exist (missing signals are left out, not counted as 0); below MIN it maps to nothing so a person decides.
 * `ambiguous` = the runner-up scored within 0.05. Each new URL is offered to the best-fitting old URL first, but several old pages may share one target (merges are legitimate).
 */
export const MAP_MIN_CONFIDENCE = 0.45;
export function buildRedirectMap(oldPages: MigPage[], newPages: MigPage[]): MapRow[] {
  const newByPath = new Map(newPages.map((p) => [pathOf(p.url), p]));
  return oldPages.map((o): MapRow => {
    const op = pathOf(o.url), same = newByPath.get(op);
    if (same) return { from: o.url, to: same.url, method: "same_path", confidence: 1, pathScore: 1, titleScore: titleSimilarity(o.title, same.title), contentScore: simhashSimilarity(o.simhash, same.simhash), ambiguous: false };
    const scored = newPages.map((n) => {
      const ps = pathSimilarity(op, pathOf(n.url)), ts = titleSimilarity(o.title ?? o.h1, n.title ?? n.h1), cs = simhashSimilarity(o.simhash, n.simhash);
      const parts: [number, number][] = [[ps, 0.35]]; if (ts !== null) parts.push([ts, 0.35]); if (cs !== null) parts.push([cs >= 0.85 ? cs : cs * 0.5, 0.3]);
      const w = parts.reduce((a, [, x]) => a + x, 0);
      return { n, ps, ts, cs, score: parts.reduce((a, [v, x]) => a + v * x, 0) / w };
    }).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < MAP_MIN_CONFIDENCE) return { from: o.url, to: null, method: "none", confidence: best ? Math.round(best.score * 100) / 100 : 0, pathScore: best?.ps ?? 0, titleScore: best?.ts ?? null, contentScore: best?.cs ?? null, ambiguous: false };
    const method: MapMethod = (best.cs ?? 0) >= 0.9 ? "content" : (best.ts ?? 0) >= 0.7 && best.ps < 0.5 ? "title" : "path_similarity";
    return { from: o.url, to: best.n.url, method, confidence: Math.round(best.score * 100) / 100, pathScore: Math.round(best.ps * 100) / 100, titleScore: best.ts === null ? null : Math.round(best.ts * 100) / 100, contentScore: best.cs === null ? null : Math.round(best.cs * 100) / 100, ambiguous: !!scored[1] && best.score - scored[1].score < 0.05 };
  });
}

export interface CrawlDiff {
  lost: string[];                                   // in the old crawl, missing from the new one
  added: string[];
  statusChanged: { url: string; before: number | null; after: number | null }[];
  titleChanged: { url: string; before: string | null; after: string | null }[];
  newlyNoindex: string[];
  canonicalChanged: { url: string; before: string | null; after: string | null }[];
  unchanged: number;
}
/** Pre/post migration crawl comparison by URL. A URL with no status in one crawl is "unknown", not a status change. */
export function compareCrawls(before: MigPage[], after: MigPage[], redirects: Map<string, string> = new Map()): CrawlDiff {
  const A = new Map(before.map((p) => [p.url, p])), B = new Map(after.map((p) => [p.url, p]));
  const out: CrawlDiff = { lost: [], added: [], statusChanged: [], titleChanged: [], newlyNoindex: [], canonicalChanged: [], unchanged: 0 };
  for (const [u, p] of A) {
    const q = B.get(u) ?? (redirects.has(u) ? B.get(redirects.get(u)!) : undefined);
    if (!q) { out.lost.push(u); continue; }
    let changed = false;
    if (p.status != null && q.status != null && p.status !== q.status) { out.statusChanged.push({ url: u, before: p.status, after: q.status }); changed = true; }
    if (p.title != null && q.title != null && p.title !== q.title) { out.titleChanged.push({ url: u, before: p.title, after: q.title }); changed = true; }
    if (p.noindex === false && q.noindex === true) { out.newlyNoindex.push(u); changed = true; }
    if (p.canonical != null && q.canonical != null && p.canonical !== q.canonical) { out.canonicalChanged.push({ url: u, before: p.canonical, after: q.canonical }); changed = true; }
    if (!changed) out.unchanged++;
  }
  for (const u of B.keys()) if (!A.has(u)) out.added.push(u);
  for (const k of ["lost", "added", "newlyNoindex"] as const) out[k].sort();
  return out;
}

export interface GscPage { page: string; clicks: number; impressions: number }
export interface LostTrafficRow { url: string; clicks: number; impressions: number; reason: "missing_in_new_crawl" | "error_status" | "noindex" | "no_redirect_target"; target: string | null }
/**
 * URLs that bring clicks in Search Console and are at risk: gone from the new crawl, answering an error, noindex, or (when a map is given) without a target.
 * Sorted by clicks. Pages with no click data are not listed (we cannot size them).
 */
export function lostTrafficRisks(gsc: GscPage[], after: MigPage[], map: MapRow[] = []): LostTrafficRow[] {
  const B = new Map(after.map((p) => [p.url, p])), M = new Map(map.map((r) => [r.from, r.to]));
  const byPage = new Map<string, GscPage>();
  for (const g of gsc) { const e = byPage.get(g.page) ?? { page: g.page, clicks: 0, impressions: 0 }; e.clicks += g.clicks; e.impressions += g.impressions; byPage.set(g.page, e); }
  const rows: LostTrafficRow[] = [];
  for (const g of byPage.values()) {
    if (!(g.clicks > 0)) continue;
    const q = B.get(g.page), target = M.get(g.page) ?? null;
    let reason: LostTrafficRow["reason"] | null = null;
    if (!q) reason = M.size ? (target ? null : "no_redirect_target") : "missing_in_new_crawl";
    else if (q.status != null && q.status >= 400) reason = "error_status";
    else if (q.noindex === true) reason = "noindex";
    if (reason) rows.push({ url: g.page, clicks: g.clicks, impressions: g.impressions, reason, target });
  }
  return rows.sort((a, b) => b.clicks - a.clicks || a.url.localeCompare(b.url));
}

/** nginx-style and Apache-style rules plus a CSV of the map; only rows with a target and no ambiguity are emitted as rules (the rest need a person). */
export function redirectRules(map: MapRow[], format: "nginx" | "apache"): string {
  const rows = map.filter((r) => r.to && !r.ambiguous && r.from !== r.to);
  const line = (r: MapRow) => { const f = pathOf(r.from); return format === "nginx" ? `rewrite ^${f.replace(/[.+?^$()[\]{}|\\]/g, "\\$&")}$ ${r.to} permanent;` : `Redirect 301 ${f} ${r.to}`; };
  return rows.map(line).join("\n") + (rows.length ? "\n" : "");
}
