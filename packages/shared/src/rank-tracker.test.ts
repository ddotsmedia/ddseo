import { describe, it, expect } from "vitest";
import { engineEnabled, featureOwnership, positionBuckets, rankUrlChanges, shareOfVoice } from "./rank-tracker.js";

describe("rank tracker helpers", () => {
  it("buckets positions and keeps not-in-top apart", () => {
    expect(positionBuckets([1, 3, 4, 10, 11, 20, 21, 100, null, 150])).toEqual({ top3: 2, p4_10: 2, p11_20: 2, p21_100: 2, outside: 2, total: 10 });
    expect(positionBuckets([]).total).toBe(0);
  });
  const it1 = (rank: number, domain: string, type = "organic") => ({ rank, domain, url: `https://${domain}/p`, type });
  it("share of voice is CTR weighted, null without stored results", () => {
    expect(shareOfVoice([], "me.com", ["a.com"])).toBeNull();
    const r = shareOfVoice([{ keyword: "k", items: [it1(1, "me.com"), it1(2, "www.a.com")] }, { keyword: "j", items: [it1(1, "a.com")] }], "me.com", ["a.com"])!;
    expect(r[0]!.share + r[1]!.share).toBeCloseTo(1);
    expect(r[1]!.share).toBeGreaterThan(r[0]!.share);
    expect(r[0]).toMatchObject({ own: true, keywords: 1 });
  });
  it("feature ownership counts own result or cited source", () => {
    const rows = [{ keyword: "a", items: [{ rank: 1, type: "ai_overview", sources: [{ url: "https://me.com/x", domain: "me.com" }] }, { rank: 2, type: "people_also_ask", sources: [] }] }, { keyword: "b", items: [{ rank: 1, type: "ai_overview", sources: [{ url: "https://z.com", domain: "z.com" }] }] }];
    expect(featureOwnership(rows, "me.com")).toEqual([{ feature: "ai_overview", present: 2, ownIn: 1, of: 2 }, { feature: "people_also_ask", present: 1, ownIn: 0, of: 2 }]);
  });
  it("URL change needs two ranking checks; null url is not a change", () => {
    const ch = rankUrlChanges([{ keyword: "k", at: "2026-01-01", url: "https://me.com/a" }, { keyword: "k", at: "2026-01-02", url: null }, { keyword: "k", at: "2026-01-03", url: "https://me.com/b" }, { keyword: "j", at: "2026-01-01", url: "https://me.com/a" }, { keyword: "j", at: "2026-01-02", url: "https://me.com/a" }]);
    expect(ch).toEqual([]);
    expect(rankUrlChanges([{ keyword: "k", at: "2026-01-01", url: "https://me.com/a" }, { keyword: "k", at: "2026-01-02", url: "https://me.com/b" }])).toEqual([{ keyword: "k", from: "https://me.com/a", to: "https://me.com/b", at: "2026-01-02" }]);
  });
  it("only Google is on without a flag", () => {
    expect(engineEnabled("google", {})).toBe(true);
    for (const e of ["bing", "yahoo", "yandex", "baidu", "youtube"]) expect(engineEnabled(e, {})).toBe(false);
    expect(engineEnabled("bing", { DDSEO_ENGINE_BING: "on" })).toBe(true);
  });
});
