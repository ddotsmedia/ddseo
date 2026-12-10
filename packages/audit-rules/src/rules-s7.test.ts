import { describe, it, expect } from "vitest";
import type { PageRecord } from "@ddseo/crawler";
import { runAudit } from "./index.js";

const sig = (o: Partial<PageRecord["signals"]> = {}): PageRecord["signals"] => ({
  images: 0, imagesMissingAlt: 0, insecureResources: [], domNodes: 0, rssFeed: false, amphtml: null,
  authorSignal: false, policyLinks: { about: false, contact: false, privacy: false }, questionHeadings: 0, tables: 0, timeDatetime: null,
  canonicalCount: 0, wordCount: 800, simhash: null, questionAnswerWords: [], tableImages: 0, summaryBlock: false, ctaCount: 1, formCount: 1,
  boilerplateWords: 100, topTerm: "service", topTermShare: 0.02, keyActionLinks: { contact: true, pricing: false, booking: false, product: false }, unlabelledFields: 0, priceText: false, ...o,
});
const page = (url: string, s: Partial<PageRecord["signals"]> = {}, o: Partial<PageRecord> = {}): PageRecord => ({
  url, depth: 1, statusCode: 200, fetchStatus: "ok", redirectChain: [], redirectStatuses: [], finalUrl: url, contentType: "text/html",
  xRobotsTag: null, title: "T", metaDescription: "D", metaRobots: null, botMetaRobots: {}, signals: sig(s),
  securityHeaders: { hsts: true, csp: true, xContentTypeOptions: true, xFrameOptions: true }, canonical: null, h1: ["H"], hreflang: [], schemaBlocks: [], outlinks: [], bytes: 10, sha256: null, fetchedAt: "2026-12-09T00:00:00Z", ...o,
} as PageRecord);
const hits = (pages: PageRecord[], rule: string) => runAudit(pages, []).filter((f) => f.ruleId === rule).flatMap((f) => f.urls);
const blog = (n: number, s: (i: number) => Partial<PageRecord["signals"]>) => Array.from({ length: n }, (_, i) => page(`https://x.com/blog/post-${i}`, s(i)));

describe("plan §2Q rules", () => {
  it("keyword stuffing: flags a page whose top word share is far above its template peers; never fires without peers, without the signal, or below 6%", () => {
    const peers = blog(5, (i) => (i === 0 ? { topTermShare: 0.12, topTerm: "dubai" } : { topTermShare: 0.02 }));
    const h = hits(peers, "keyword-stuffing-suspected");
    expect(h.map((x) => x.url)).toEqual(["https://x.com/blog/post-0"]);
    expect(h[0]!.detail).toMatchObject({ term: "dubai", share: 12 });
    expect(hits(peers.slice(0, 3), "keyword-stuffing-suspected")).toEqual([]);                       // fewer than 4 peers: no comparison possible
    expect(hits(blog(5, () => ({ topTermShare: null, topTerm: null })), "keyword-stuffing-suspected")).toEqual([]);   // unknown is skipped, not 0
    expect(hits(blog(5, (i) => ({ topTermShare: i === 0 ? 0.05 : 0.01 })), "keyword-stuffing-suspected")).toEqual([]);  // under the 6% floor

  });

  it("thin page vs template: compares main-text words with the template median", () => {
    const pages = blog(5, (i) => (i === 0 ? { wordCount: 220, boilerplateWords: 100 } : { wordCount: 1100, boilerplateWords: 100 }));
    expect(hits(pages, "thin-page-vs-template").map((x) => x.url)).toEqual(["https://x.com/blog/post-0"]);
    expect(hits(blog(5, (i) => (i === 0 ? { wordCount: 220 } : { wordCount: 350, boilerplateWords: 100 })), "thin-page-vs-template").length).toBe(0);   // median under 300: short template, nothing to compare
    expect(hits(blog(5, () => ({ boilerplateWords: null })), "thin-page-vs-template")).toEqual([]);
  });

  it("boilerplate-heavy: needs both a high boilerplate share and little own text", () => {
    const pages = [page("https://x.com/a", { wordCount: 400, boilerplateWords: 380 }), page("https://x.com/b", { wordCount: 1500, boilerplateWords: 1300 }), page("https://x.com/c", { wordCount: 40, boilerplateWords: 40 }), page("https://x.com/d", { wordCount: 400, boilerplateWords: null })];
    expect(hits(pages, "boilerplate-heavy-page").map((x) => x.url)).toEqual(["https://x.com/a"]);
  });

  it("agent readiness: shell pages without key-action links, unlabelled fields, and unreadable prices are reported as info-level findings", () => {
    const shell = page("https://x.com/", { wordCount: 30, keyActionLinks: { contact: false, pricing: false, booking: false, product: false } }, { depth: 0 });
    const ok = page("https://x.com/home", { wordCount: 30, keyActionLinks: { contact: true, pricing: false, booking: false, product: false } });
    const old = page("https://x.com/old", { wordCount: 30, keyActionLinks: null });
    expect(hits([shell, ok, old], "agent-key-actions-need-js").map((x) => x.url)).toEqual(["https://x.com/"]);
    expect(hits([page("https://x.com/f", { unlabelledFields: 2 }), page("https://x.com/g", { unlabelledFields: 0 }), page("https://x.com/h", { unlabelledFields: null })], "agent-form-fields-unlabelled").map((x) => x.url)).toEqual(["https://x.com/f"]);
    const priced = page("https://x.com/products/a", { priceText: true });
    const marked = page("https://x.com/products/b", { priceText: true }, { schemaBlocks: [{ valid: true, types: ["Product"], product: { offerComplete: true, aggregateRating: false, brand: false, identifier: false } }] });
    expect(hits([priced, marked], "agent-price-not-machine-readable").map((x) => x.url)).toEqual(["https://x.com/products/a"]);
    for (const id of ["agent-key-actions-need-js", "agent-form-fields-unlabelled", "agent-price-not-machine-readable"]) {
      const f = runAudit([shell, page("https://x.com/f", { unlabelledFields: 2 }), priced], []).find((x) => x.ruleId === id);
      expect(f?.severity).toBe("low");                                                       // informational, no "AI agent score"
    }
  });

  it("ecommerce: variant URLs without a main-product canonical and thin collection pages", () => {
    const v1 = page("https://x.com/products/shirt?color=red"), v2 = page("https://x.com/products/shirt?color=blue", {}, { canonical: "https://x.com/products/shirt" }), v3 = page("https://x.com/products/shirt?utm=a");
    expect(hits([v1, v2, v3], "variant-url-indexable-duplicate").map((x) => x.url)).toEqual(["https://x.com/products/shirt?color=red"]);
    const thin = page("https://x.com/collections/shoes", { wordCount: 60 }, { outlinks: ["https://x.com/products/a", "https://x.com/products/b"] });
    const full = page("https://x.com/collections/hats", { wordCount: 60 }, { outlinks: ["a", "b", "c", "d"].map((x) => "https://x.com/products/" + x) });
    expect(hits([thin, full], "thin-collection-page").map((x) => x.url)).toEqual(["https://x.com/collections/shoes"]);
  });
});
