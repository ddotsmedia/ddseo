/** Refresh queue: pages and claims worth revisiting, derived from stored observations only. Candidates for a human, not verdicts. */
export type RefreshReason = "content_decay" | "rank_loss" | "outdated_claim";
export interface RefreshItem { reason: RefreshReason; target: string; why: string; priority: number; evidence: Record<string, unknown> }
export const REFRESH_VERSION = "refresh-v1";

export interface RankPair { keyword: string; latest: number | null; previous: number | null; url?: string | null }

/** A keyword lost ground: it fell 3+ positions, or left the top 10 after being in it. `latest` null = ranked outside the tracked depth (a real observation); callers must not pass failed checks. */
export function rankLosses(pairs: RankPair[], minDrop = 3): RefreshItem[] {
  return pairs.flatMap((p) => {
    if (p.previous === null) return [];                                    // was not ranking: nothing to lose
    const left = p.previous <= 10 && (p.latest === null || p.latest > 10);
    const drop = p.latest === null ? null : p.latest - p.previous;
    if (!left && !(drop !== null && drop >= minDrop)) return [];
    return [{
      reason: "rank_loss" as const, target: p.url ?? p.keyword,
      why: p.latest === null ? `"${p.keyword}" fell from #${p.previous} to outside the tracked results` : `"${p.keyword}" fell from #${p.previous} to #${p.latest}`,
      priority: left ? 1 : Math.min(1, (drop ?? 0) / 20), evidence: { keyword: p.keyword, previous: p.previous, latest: p.latest },
    }];
  });
}

export function decayItems(decay: { page: string; baseline: number; recent: number; vs: "3m" | "6m" }[]): RefreshItem[] {
  return decay.map((d) => ({ reason: "content_decay" as const, target: d.page, why: `Monthly clicks ${Math.round(d.recent)} vs ${Math.round(d.baseline)} over the previous ${d.vs}`, priority: Math.max(0, Math.min(1, (d.baseline - d.recent) / d.baseline)), evidence: { baseline: d.baseline, recent: d.recent, window: d.vs } }));
}

/** An AI answer states a fact that conflicts with the owner-confirmed brand facts (price, location, contact): update the source page so models learn the right value. */
export function claimItems(flags: { prompt: string; surface: string; fact: string; claim: string; expected: string; reason: string }[], ownUrl: string): RefreshItem[] {
  const seen = new Set<string>();
  return flags.flatMap((f) => {
    const k = `${f.reason}|${f.claim}`;
    if (seen.has(k)) return [];
    seen.add(k);
    return [{ reason: "outdated_claim" as const, target: ownUrl, why: `${f.surface} says "${f.claim}" but your confirmed ${f.fact} is ${f.expected}`, priority: 0.8, evidence: { prompt: f.prompt, surface: f.surface, reason: f.reason, claim: f.claim, expected: f.expected } }];
  });
}

export function buildRefreshQueue(...lists: RefreshItem[][]): RefreshItem[] {
  return lists.flat().sort((a, b) => b.priority - a.priority || a.target.localeCompare(b.target) || a.reason.localeCompare(b.reason));
}
