import { describe, it, expect } from "vitest";
import { domainOverview, filterIdeas, gapCsv, ideasCsv, keywordGap, mergeIdeas, seedVariants, trendDirection, type KeywordIdea, type RankedKeyword } from "./index.js";

const idea = (o: Partial<KeywordIdea> & { keyword: string }): KeywordIdea => ({ kind: "idea", volume: null, kd: null, intent: null, cpc: null, trend: null, serpFeatures: [], ...o });
const rk = (keyword: string, position: number, volume: number | null = 100): RankedKeyword => ({ keyword, position, url: `https://x.test/${keyword.replace(/\s/g, "-")}`, volume, kd: null, cpc: null, intent: null });

describe("keyword intel (pure)", () => {
  it("filters never match a missing metric", () => {
    const a = [idea({ keyword: "a b", volume: 500, kd: 20 }), idea({ keyword: "c", volume: null, kd: 10 }), idea({ keyword: "dental", volume: 50, kd: null, intent: "commercial" })];
    expect(filterIdeas(a, { minVolume: 100 }).map((i) => i.keyword)).toEqual(["a b"]);
    expect(filterIdeas(a, { maxKd: 30 }).map((i) => i.keyword)).toEqual(["a b", "c"]);
    expect(filterIdeas(a, { intents: ["commercial"] }).map((i) => i.keyword)).toEqual(["dental"]);
    expect(filterIdeas(a, { minWords: 2, exclude: ["z"] }).map((i) => i.keyword)).toEqual(["a b"]);
    expect(filterIdeas(a, { include: ["den"] }).map((i) => i.keyword)).toEqual(["dental"]);
  });
  it("trend direction needs 6 known months", () => {
    expect(trendDirection([1, 2, 3])).toBeNull();
    expect(trendDirection([10, 10, 10, 20, 20, 20])).toBe("rising");
    expect(trendDirection([20, 20, 20, 10, 10, 10])).toBe("falling");
    expect(filterIdeas([idea({ keyword: "k", trend: [10, 10, 10, 20, 20, 20] })], { trend: "rising" })).toHaveLength(1);
  });
  it("seed variants add transliterations only when asked; merge keeps the entry with volume", () => {
    expect(seedVariants("seo", false)).toEqual([{ text: "seo", via: null }]);
    const v = seedVariants("نور", true);
    expect(v[0]).toEqual({ text: "نور", via: null });
    expect(v.length).toBeGreaterThan(1);
    expect(mergeIdeas([[idea({ keyword: "A" })], [idea({ keyword: "a", volume: 5 })]])).toEqual([idea({ keyword: "a", volume: 5 })]);
  });
  it("domain overview: traffic is an estimate with methodology; null when no volume is known", () => {
    const o = domainOverview([rk("a", 1, 1000), rk("b", 11, 1000), rk("c", 2, null)]);
    expect(o.keywords).toBe(3);
    expect(o.trafficEstimate).toBe(Math.round(1000 * 0.28 + 1000 * 0.017));
    expect(o.methodology).toMatch(/Estimated/);
    expect(o.positions).toEqual({ top3: 2, top10: 0, top20: 1, rest: 0 });
    expect(domainOverview([rk("c", 2, null)]).trafficEstimate).toBeNull();
    expect(domainOverview([]).trafficEstimate).toBeNull();
  });
  it("gap views: missing / weak / strong / shared; keywords only you rank for are not gap rows", () => {
    const you = [rk("weak one", 15), rk("strong one", 2), rk("shared one", 6), rk("only me", 1)];
    const g = keywordGap(you, { "r1.test": [rk("missing one", 3, 900), rk("weak one", 4), rk("strong one", 9), rk("shared one", 7)], "r2.test": [rk("missing one", 8)] });
    const view = Object.fromEntries(g.map((r) => [r.keyword, r.view]));
    expect(view).toEqual({ "missing one": "missing", "weak one": "weak", "strong one": "strong", "shared one": "shared" });
    expect(g[0]!.keyword).toBe("missing one");
    expect(g[0]).toMatchObject({ you: null, best: 3, rivals: { "r1.test": 3, "r2.test": 8 } });
  });
  it("max 4 rivals; csv neutralises formulas and keeps blanks for missing", () => {
    const r = Object.fromEntries(["a", "b", "c", "d", "e"].map((n) => [`${n}.test`, [rk("k", 3)]]));
    expect(Object.keys(keywordGap([], r)[0]!.rivals)).toHaveLength(4);
    const csv = ideasCsv([idea({ keyword: "=cmd" })]);
    expect(csv).toContain("'=cmd,idea,,,,,,estimated");
    expect(gapCsv([], [])).toBe("");
  });
});
