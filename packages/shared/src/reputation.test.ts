import { describe, it, expect } from "vitest";
import { negativeTrend, reviewTrend, type SentimentSample } from "./reputation.js";

const now = new Date("2026-12-10");
const day = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const mk = (n: number, daysAgo: number, neg: number): SentimentSample[] => Array.from({ length: n }, (_, i) => ({ at: day(daysAgo + i % 5), sentiment: i < neg ? "negative" : "positive" }));
describe("reputation", () => {
  it("alerts when the recent negative share rises well above the brand's own baseline", () => {
    const t = negativeTrend([...mk(20, 60, 2), ...mk(10, 5, 5)], now);
    expect(t).toMatchObject({ recent: 10, earlier: 20, alert: true }); expect(t.recentShare).toBe(0.5); expect(t.baselineShare).toBeCloseTo(0.1);
    expect(negativeTrend([...mk(20, 60, 2), ...mk(10, 5, 2)], now).alert).toBe(false);
  });
  it("needs enough data and ignores unclassified mentions (unknown is not neutral)", () => {
    expect(negativeTrend(mk(4, 5, 4), now)).toMatchObject({ alert: false, recentShare: null });
    expect(negativeTrend([...mk(20, 60, 2), ...Array.from({ length: 10 }, () => ({ at: day(3), sentiment: null }))], now).recentShare).toBeNull();
  });
  it("review trend compares the two latest snapshots per platform", () => {
    const t = reviewTrend([{ platform: "google", rating: 4.5, count: 100, at: "2026-11-01" }, { platform: "google", rating: 4.3, count: 120, at: "2026-12-01" }, { platform: "trustpilot", rating: null, count: null, at: "2026-12-01" }]);
    expect(t).toEqual([{ platform: "google", rating: 4.3, count: 120, at: "2026-12-01", ratingChange: -0.2, countChange: 20 }, { platform: "trustpilot", rating: null, count: null, at: "2026-12-01", ratingChange: null, countChange: null }]);
  });
});
