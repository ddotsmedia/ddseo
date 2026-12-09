/** Deterministic SERP analysis helpers (no provider calls). */
export interface SerpTop { keyword: string; urls: string[] }

const key = (u: string) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/$/, "")}`; } catch { return u; } };

/** Topic clusters: keywords join a cluster when they share >= minShared of their top-10 URLs with any member (single-link, order-independent). */
export function clusterBySerpOverlap(serps: SerpTop[], minShared = 3): { keywords: string[]; sharedUrls: string[] }[] {
  const sets = serps.map((s) => new Set(s.urls.slice(0, 10).map(key)));
  const parent = serps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < serps.length; i++) for (let j = i + 1; j < serps.length; j++) {
    let n = 0; for (const u of sets[i]!) if (sets[j]!.has(u)) n++;
    if (n >= minShared) parent[find(j)] = find(i);
  }
  const groups = new Map<number, number[]>();
  serps.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  return [...groups.values()].map((idx) => {
    const counts = new Map<string, number>();
    for (const i of idx) for (const u of sets[i]!) counts.set(u, (counts.get(u) ?? 0) + 1);
    return { keywords: idx.map((i) => serps[i]!.keyword).sort(), sharedUrls: [...counts].filter(([, c]) => c > 1).map(([u]) => u).sort() };
  }).sort((a, b) => b.keywords.length - a.keywords.length || a.keywords[0]!.localeCompare(b.keywords[0]!));
}

export interface QueryPageRow { query: string; page: string; impressions: number; clicks: number }

/** Cannibalisation: a query where 2+ own URLs each earn at least minImpressions. Impression counts are connected-class GSC data. */
export function findCannibalisation(rows: QueryPageRow[], minImpressions = 10): { query: string; pages: { page: string; impressions: number; clicks: number }[] }[] {
  const byQuery = new Map<string, QueryPageRow[]>();
  for (const r of rows) if (r.impressions >= minImpressions) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
  return [...byQuery].filter(([, rs]) => new Set(rs.map((r) => key(r.page))).size >= 2)
    .map(([query, rs]) => ({ query, pages: rs.map(({ page, impressions, clicks }) => ({ page, impressions, clicks })).sort((a, b) => b.impressions - a.impressions) }))
    .sort((a, b) => a.query.localeCompare(b.query));
}

export interface PagePeriod { page: string; clicksRecent: number; clicks3m: number | null; clicks6m: number | null }

/** Content decay: recent monthly clicks below 70% of the page's own baseline. A missing baseline is "unknown", never decay. */
export function findDecay(pages: PagePeriod[], threshold = 0.7): { page: string; baseline: number; recent: number; vs: "3m" | "6m" }[] {
  return pages.flatMap((p) => {
    const b = p.clicks3m !== null && p.clicks3m > 0 ? { v: p.clicks3m, vs: "3m" as const } : p.clicks6m !== null && p.clicks6m > 0 ? { v: p.clicks6m, vs: "6m" as const } : null;
    return b && p.clicksRecent < b.v * threshold ? [{ page: p.page, baseline: b.v, recent: p.clicksRecent, vs: b.vs }] : [];
  });
}

/** Paid vs organic overlap from a stored SERP: domains present in both the ads block and the organic results. */
export function paidOrganicOverlap(items: { type: string; domain: string }[]): string[] {
  const paid = new Set(items.filter((i) => i.type === "paid").map((i) => i.domain.replace(/^www\./, "")));
  return [...new Set(items.filter((i) => i.type === "organic").map((i) => i.domain.replace(/^www\./, "")).filter((d) => paid.has(d)))].sort();
}
