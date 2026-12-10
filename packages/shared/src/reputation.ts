/** Reputation: mention sentiment, reviews and AI brand-accuracy flags. Alerts compare with the brand's OWN baseline, never an industry norm. */
export const REPUTATION_VERSION = "reputation-v1";
export interface SentimentSample { at: string; sentiment: "positive" | "neutral" | "negative" | null }

/** Negative share in the last `windowDays` versus the earlier samples. null = not enough data (needs 5 recent and 10 earlier classified samples). */
export function negativeTrend(samples: SentimentSample[], now = new Date(), windowDays = 30) {
  const cut = now.getTime() - windowDays * 86_400_000;
  const classified = samples.filter((s) => s.sentiment !== null);
  const recent = classified.filter((s) => new Date(s.at).getTime() >= cut), earlier = classified.filter((s) => new Date(s.at).getTime() < cut);
  const share = (xs: SentimentSample[]) => xs.filter((s) => s.sentiment === "negative").length / xs.length;
  if (recent.length < 5 || earlier.length < 10) return { recent: recent.length, earlier: earlier.length, recentShare: null, baselineShare: null, alert: false };
  const r = share(recent), b = share(earlier);
  return { recent: recent.length, earlier: earlier.length, recentShare: r, baselineShare: b, alert: r >= b + 0.15 && r >= 0.2 };
}
export interface ReviewSummary { platform: string; rating: number | null; count: number | null; at: string }
/** Rating trend per platform: latest vs previous snapshot. A platform with one snapshot has no trend (null). */
export function reviewTrend(rows: ReviewSummary[]) {
  const by = new Map<string, ReviewSummary[]>();
  for (const r of rows) by.set(r.platform, [...(by.get(r.platform) ?? []), r]);
  return [...by].map(([platform, rs]) => {
    const s = [...rs].sort((a, b) => b.at.localeCompare(a.at)), [cur, prev] = s;
    return { platform, rating: cur!.rating, count: cur!.count, at: cur!.at, ratingChange: prev && cur!.rating !== null && prev.rating !== null ? Math.round((cur!.rating - prev.rating) * 100) / 100 : null, countChange: prev && cur!.count !== null && prev.count !== null ? cur!.count - prev.count : null };
  }).sort((a, b) => a.platform.localeCompare(b.platform));
}
