import { describe, it, expect } from "vitest";
import { clusterBySerpOverlap, findCannibalisation, findDecay, paidOrganicOverlap } from "./serp-analysis.js";
import { classifyPlatform } from "./platforms.js";

const urls = (...n: number[]) => n.map((i) => `https://s${i}.test/p`);
describe("platform registry", () => {
  it("matches exact hosts, wildcard subdomains, and not the bare wildcard apex", () => {
    expect(classifyPlatform("https://foo.github.io/x")?.type).toBe("docs");
    expect(classifyPlatform("https://www.reddit.com/r/a")?.type).toBe("ugc");
    expect(classifyPlatform("my-app.vercel.app")?.type).toBe("site_builder");
    expect(classifyPlatform("github.io")).toBeNull();
    expect(classifyPlatform("example.ae")).toBeNull();
    expect(classifyPlatform("https://x.notion.site/a")).toMatchObject({ type: "documents", version: 1 });
  });
});
describe("SERP analysis", () => {
  it("clusters by shared top-10 URLs, single-link, order independent", () => {
    const serps = [{ keyword: "a", urls: urls(1, 2, 3, 4) }, { keyword: "b", urls: urls(2, 3, 4, 9) }, { keyword: "c", urls: urls(4, 9, 10, 11) }, { keyword: "z", urls: urls(50, 51) }];
    const c = clusterBySerpOverlap(serps, 3);
    expect(c.map((x) => x.keywords)).toEqual([["a", "b"], ["c"], ["z"]]);
    expect(clusterBySerpOverlap([...serps].reverse(), 3).map((x) => x.keywords)).toEqual([["a", "b"], ["c"], ["z"]]);
    expect(c[0]!.sharedUrls).toHaveLength(3);
  });
  it("flags cannibalisation only with 2+ distinct own URLs above the impression floor", () => {
    const r = findCannibalisation([
      { query: "q1", page: "https://a.test/x", impressions: 50, clicks: 2 }, { query: "q1", page: "https://a.test/y/", impressions: 20, clicks: 1 },
      { query: "q2", page: "https://a.test/x", impressions: 50, clicks: 2 }, { query: "q2", page: "https://a.test/x/", impressions: 20, clicks: 1 },
      { query: "q3", page: "https://a.test/x", impressions: 50, clicks: 2 }, { query: "q3", page: "https://a.test/y", impressions: 3, clicks: 0 }]);
    expect(r.map((x) => x.query)).toEqual(["q1"]);
    expect(r[0]!.pages[0]!.page).toBe("https://a.test/x");
  });
  it("decay needs a baseline; missing baseline is not decay", () => {
    const r = findDecay([{ page: "a", clicksRecent: 10, clicks3m: 100, clicks6m: null }, { page: "b", clicksRecent: 0, clicks3m: null, clicks6m: null }, { page: "c", clicksRecent: 90, clicks3m: 100, clicks6m: 200 }, { page: "d", clicksRecent: 5, clicks3m: 0, clicks6m: 50 }]);
    expect(r.map((x) => [x.page, x.vs])).toEqual([["a", "3m"], ["d", "6m"]]);
  });
  it("paid/organic overlap lists domains in both", () => {
    expect(paidOrganicOverlap([{ type: "paid", domain: "www.a.test" }, { type: "organic", domain: "a.test" }, { type: "organic", domain: "b.test" }, { type: "paid", domain: "c.test" }])).toEqual(["a.test"]);
  });
});
