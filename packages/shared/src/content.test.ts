import { describe, it, expect } from "vitest";
import { contentInventory, ctaIntentMatch, inlinkCounts, internalLinkQueue, offSitePresence, profileConsistency, topicCoverage } from "./content.js";

describe("content intelligence", () => {
  it("off-site presence lists only platforms that were actually cited or ranked, and which the brand has no profile on", () => {
    const r = offSitePresence({ citedDomains: [["reddit.com", "acme.com"], ["reddit.com", "g2.com"], ["unknown.example"]], serpDomains: ["www.youtube.com", "g2.com", "news.com"], sameAs: ["https://www.g2.com/products/acme"], ownHost: "acme.com" });
    expect(r.platforms.map((p) => [p.host, p.citedInAnswers, p.serpAppearances, p.brandHasProfile])).toEqual([["g2.com", 1, 1, true], ["reddit.com", 2, 0, false], ["youtube.com", 0, 1, false]]);
    expect(r.missing.map((p) => p.host)).toEqual(["reddit.com", "youtube.com"]);
    expect(r.youtube).toEqual({ inSameAs: false, citedInAnswers: 0, serpAppearances: 1 });
  });
  it("profile consistency checks only the facts that exist", () => {
    expect(profileConsistency({ name: "Acme LLC", phone: "+971 4 123 4567" }, "Welcome to ACME LLC. Call 04-123 4567").mismatches).toEqual(["phone"]);   // digits 971.. not present
    expect(profileConsistency({ name: "Acme LLC", phone: "+971 4 123 4567" }, "Acme LLC +971 4 123 4567").mismatches).toEqual([]);
    expect(profileConsistency({ name: "Acme" }, "Other co").mismatches).toEqual(["name"]);
  });
  it("inventory: freshness uses 12 months, undated pages are unknown; low-inlink pages are listed", () => {
    const pages = [{ url: "/a", wordCount: 500, timeDatetime: "2026-10-01", tables: 0, authorSignal: true, title: "A" }, { url: "/b", wordCount: 300, timeDatetime: "2024-01-01", tables: 1, authorSignal: false, title: "B" }, { url: "/c", wordCount: 100, timeDatetime: null, tables: 0, authorSignal: false, title: null }];
    const inl = inlinkCounts([{ url: "/a", outlinks: ["/b", "/c", "/x"] }, { url: "/b", outlinks: ["/a", "/c"] }, { url: "/c", outlinks: [] }]);
    expect(inl.get("/c")).toBe(2);
    const inv = contentInventory(pages, inl, new Date("2026-12-10"));
    expect(inv).toMatchObject({ pages: 3, totalWords: 900, freshness: { fresh: 1, old: 1, undated: 1 } });
    expect(inv.freshness.oldUrls).toEqual(["/b"]);
    expect(inv.lowInlinkUrls).toEqual(["/a", "/b"]);                  // one inlink each
  });
  it("link queue suggests missing links inside a SERP cluster and nothing for unknown pages", () => {
    const out = new Map([["/a", new Set(["/b"])], ["/b", new Set<string>()]]);
    const q = internalLinkQueue([{ keywords: ["crm pricing", "crm cost"], urls: ["/a", "/b", "/z"] }], out);
    expect(q.map((x) => `${x.from}>${x.to}`)).toEqual(["/b>/a"]);     // /z was not crawled: no suggestion from it
  });
  it("topic coverage: shared SERP title terms versus our page; no SERP = unknown", () => {
    const titles = ["CRM pricing guide for startups 2026", "Startups CRM pricing explained", "Best CRM for startups: pricing", "Unrelated page"];
    const c = topicCoverage("crm software", titles, "CRM software and pricing for small teams");
    expect(c.terms.map((t) => [t.term, t.covered])).toEqual([["pricing", true], ["startups", false]]);
    expect(c.coverage).toBe(0.5);
    expect(topicCoverage("x", [], "y").coverage).toBeNull();
  });
  it("CTA-intent match flags pages earning buying-intent searches with no conversion route", () => {
    const rows = [
      { page: "/pricing", queries: [{ query: "crm pricing", impressions: 800 }, { query: "what is a crm", impressions: 200 }], ctaCount: 0, formCount: 0, contactLink: false },
      { page: "/blog/what", queries: [{ query: "what is a crm", impressions: 900 }, { query: "crm cost", impressions: 100 }], ctaCount: 0, formCount: 0, contactLink: false },
      { page: "/buy", queries: [{ query: "buy crm", impressions: 500 }], ctaCount: 2, formCount: 0, contactLink: false },
    ];
    expect(ctaIntentMatch(rows).map((x) => x.page)).toEqual(["/pricing"]);
  });
});
