import { describe, it, expect } from "vitest";
import { aeoVisibility, paaQuestions, topTenShare, zeroClickExposure, type SerpEvidenceItem } from "./aeo.js";

const aio = (...d: string[]): SerpEvidenceItem => ({ rank: 1, url: "", domain: "", type: "ai_overview", sources: d.map((x) => ({ url: `https://${x}/`, domain: x })) });
const paa = (t: string, ...d: string[]): SerpEvidenceItem => ({ rank: 3, url: "", domain: "", type: "people_also_ask", title: t, sources: d.map((x) => ({ url: `https://${x}/`, domain: x })) });
const snip = (d: string): SerpEvidenceItem => ({ rank: 2, url: `https://${d}/`, domain: d, type: "featured_snippet" });
const org = (rank: number, d: string): SerpEvidenceItem => ({ rank, url: `https://${d}/`, domain: d, type: "organic" });

describe("AEO visibility", () => {
  const serps = [
    { question: "q1", items: [aio("a.test", "x.test"), snip("rival.test"), paa("P1", "a.test")] },
    { question: "q2", items: [paa("P1", "rival.test"), paa("P2", "rival.test")] },
    { question: "q3", items: [org(1, "x.test")] },
  ];
  it("reports numerator/denominator per measure over the cohort", () => {
    const v = aeoVisibility(serps, "a.test");
    expect(v.paaPresent).toEqual({ numerator: 2, denominator: 3 });
    expect(v.paaOwn).toEqual({ numerator: 1, denominator: 3 });
    expect(v.featuredSnippetOwn).toEqual({ numerator: 0, denominator: 3 });
    expect(v.aiOverviewPresent).toEqual({ numerator: 1, denominator: 3 });
    expect(v.aiOverviewCitesOwn).toEqual({ numerator: 1, denominator: 3 });
  });
  it("lists PAA questions with how many SERPs show them", () => {
    expect(paaQuestions(serps)).toEqual([{ question: "P1", seenIn: 2 }, { question: "P2", seenIn: 1 }]);
  });
});
describe("zero-click and share", () => {
  it("flags high-impression low-CTR queries only when the SERP has AIO or a snippet", () => {
    const m = new Map<string, SerpEvidenceItem[]>([["a", [aio("x.test")]], ["b", [org(1, "x.test")]], ["c", [snip("x.test")]]]);
    const r = zeroClickExposure([{ query: "a", impressions: 1000, clicks: 5 }, { query: "b", impressions: 1000, clicks: 5 }, { query: "c", impressions: 1000, clicks: 200 }, { query: "d", impressions: 5000, clicks: 1 }], m);
    expect(r.map((x) => x.query)).toEqual(["a"]);
  });
  it("splits top-10 into owned/competitor/platform/other; no SERPs = null share", () => {
    const r = topTenShare([{ keyword: "k", items: [org(1, "a.test"), org(2, "rival.test"), org(3, "www.reddit.com"), org(4, "x.test"), org(11, "a.test")] }], { owned: "a.test", competitors: ["rival.test"] });
    expect(r.total).toBe(4);
    expect(r.counts).toMatchObject({ owned: 1, competitor: 1, ugc: 1, other: 1 });
    expect(topTenShare([], { owned: "a.test", competitors: [] }).share).toBeNull();
  });
});

import { bofuGaps, competitorIntel } from "./aeo.js";
describe("competitor intel and BOFU gaps", () => {
  it("counts per-competitor ranking, overlap and competitor-only keywords", () => {
    const serps = [
      { keyword: "k1", items: [org(1, "a.test"), org(2, "rival.test")] },
      { keyword: "k2", items: [org(1, "rival.test")] },
      { keyword: "k3", items: [org(12, "rival.test"), org(3, "x.test")] },
    ];
    const r = competitorIntel(serps, { owned: "a.test", competitors: ["rival.test"] });
    expect(r.ownRanking).toEqual({ numerator: 1, denominator: 3 });
    expect(r.competitors[0]).toEqual({ domain: "rival.test", ranking: { numerator: 2, denominator: 3 }, overlap: 1, theyOnly: ["k2"] });
  });
  it("flags only checked BOFU keywords without a top-10 page", () => {
    const g = bofuGaps([
      { keyword: "acme alternatives", checked: true, ownRank: null }, { keyword: "acme vs rival", checked: true, ownRank: 15 }, { keyword: "best seo tool", checked: true, ownRank: 3 },
      { keyword: "seo pricing dubai", checked: false, ownRank: null }, { keyword: "what is seo", checked: true, ownRank: null }, { keyword: "بدائل اكمي", checked: true, ownRank: null }]);
    expect(g).toEqual([{ keyword: "acme alternatives", kind: "alternatives" }, { keyword: "acme vs rival", kind: "versus" }, { keyword: "بدائل اكمي", kind: "alternatives" }]);
  });
});
