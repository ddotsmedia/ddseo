import { describe, it, expect } from "vitest";
import { anchorDistribution, classifyAnchor, classifyRefDomain, dependencyRisk, linkDiff, linkGap, summariseDomains, type RefDomain } from "./backlinks.js";

const d = (domain: string, o: Partial<RefDomain> = {}): RefDomain => ({ domain, backlinks: 5, rank: 40, dofollow: 5, nofollow: 0, ugc: 0, sponsored: 0, firstSeen: null, lastSeen: null, ...o });

describe("backlink analysis", () => {
  it("platform and profile links are never editorial; nofollow, ugc and sponsored-only domains are not either", () => {
    expect(classifyRefDomain(d("news.example.com"))).toEqual({ kind: "editorial", platform: null });
    expect(classifyRefDomain(d("github.com")).kind).toBe("profile_or_platform");
    expect(classifyRefDomain(d("someone.medium.com"))).toMatchObject({ kind: "profile_or_platform", platform: "publishing" });
    expect(classifyRefDomain(d("blog.test", { dofollow: 0, nofollow: 5 })).kind).toBe("nofollow_only");
    expect(classifyRefDomain(d("ads.test", { sponsored: 5 })).kind).toBe("sponsored_only");
    expect(classifyRefDomain(d("forum.test", { ugc: 5 })).kind).toBe("ugc_only");
    const s = summariseDomains([d("a.com"), d("b.com"), d("reddit.com"), d("c.com", { dofollow: 0 })]);
    expect(s).toMatchObject({ referringDomains: 4, byKind: { editorial: 2, profile_or_platform: 1, nofollow_only: 1 }, editorialShare: 0.5 });
    expect(summariseDomains([]).editorialShare).toBeNull();                            // no data is not 0%
  });
  it("anchor distribution: branded, exact match, url, generic, empty; the over-optimisation note needs 20+ links and >30% exact", () => {
    expect(classifyAnchor("Acme CRM", ["acme"], ["crm software"])).toBe("branded");
    expect(classifyAnchor("CRM software", ["acme"], ["crm software"])).toBe("exact_match");
    expect(classifyAnchor("https://acme.com/x", ["acme"], [])).toBe("url");
    expect(classifyAnchor("click here", [], [])).toBe("generic");
    expect(classifyAnchor("  ", [], [])).toBe("empty");
    const rows = (n: number, a: string) => Array.from({ length: n }, (_, i) => ({ domainFrom: `d${i}.com`, urlFrom: `https://d${i}.com/`, anchor: a, rel: [] }));
    const flagged = anchorDistribution([...rows(8, "crm software"), ...rows(14, "Acme")], ["acme"], ["crm software"]);
    expect(flagged.counts).toMatchObject({ exact_match: 8, branded: 14 }); expect(flagged.note).toMatch(/Information only/);
    expect(anchorDistribution(rows(10, "crm software"), [], ["crm software"]).note).toBeNull();      // too few links to say anything
    expect(anchorDistribution([], [], []).shares).toBeNull();
  });
  it("new/lost between snapshots and the link gap against competitors", () => {
    expect(linkDiff(["a.com", "b.com"], ["b.com", "c.com"])).toEqual({ new: ["c.com"], lost: ["a.com"] });
    const gap = linkGap(["mine.com"], { rivalA: ["mine.com", "x.com", "y.com"], rivalB: ["x.com", "z.com"], rivalC: ["x.com", "y.com"] });
    expect(gap).toEqual([{ domain: "x.com", linksToCompetitors: ["rivalA", "rivalB", "rivalC"] }, { domain: "y.com", linksToCompetitors: ["rivalA", "rivalC"] }]);
    expect(linkGap([], {})).toEqual([]);
  });
  it("dependency risk flags only a large, weak-source share and is informational with the policy link", () => {
    const weak = Array.from({ length: 12 }, (_, i) => d(`s${i}.netlify.app`)), good = Array.from({ length: 13 }, (_, i) => d(`site${i}.com`));
    const r = dependencyRisk([...weak, ...good])!;
    expect(r.share).toBeCloseTo(0.48); expect(r.policyUrl).toContain("developers.google.com"); expect(r.note).toMatch(/Information only/);
    expect(dependencyRisk(good)).toBeNull(); expect(dependencyRisk(weak.slice(0, 5))).toBeNull();
  });
});
