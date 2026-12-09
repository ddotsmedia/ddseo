import { describe, it, expect } from "vitest";
import type { PageRecord } from "@ddseo/crawler";
import { runAudit } from "./index.js";

const page = (url: string, o: Partial<PageRecord> = {}): PageRecord => ({
  url, depth: 1, statusCode: 200, fetchStatus: "ok", redirectChain: [], finalUrl: url, contentType: "text/html",
  xRobotsTag: null, title: "T", metaDescription: "A description", metaRobots: null, canonical: url, h1: ["H"],
  hreflang: [], schemaBlocks: [], outlinks: [], bytes: 10, sha256: null, fetchedAt: "2026-12-09T00:00:00Z", ...o,
});

const hits = (pages: PageRecord[], sitemap: string[], ruleId: string) =>
  runAudit(pages, sitemap).filter((f) => f.ruleId === ruleId).flatMap((f) => f.urls.map((u) => u.url)).sort();

describe("S2 rule pack (synthetic pages)", () => {
  it("meta-description-missing fires only on indexable pages without a description", () => {
    const pages = [page("https://x.com/a", { metaDescription: null }), page("https://x.com/b"), page("https://x.com/c", { metaDescription: null, metaRobots: "noindex" })];
    expect(hits(pages, [], "meta-description-missing")).toEqual(["https://x.com/a"]);
  });

  it("meta-description-duplicate groups identical descriptions, case-insensitive", () => {
    const pages = [page("https://x.com/a", { metaDescription: "Same" }), page("https://x.com/b", { metaDescription: " same " }), page("https://x.com/c", { metaDescription: "Other" })];
    expect(hits(pages, [], "meta-description-duplicate")).toEqual(["https://x.com/a", "https://x.com/b"]);
  });

  it("click-depth-gt-3 fires above depth 3 only", () => {
    const pages = [page("https://x.com/d3", { depth: 3 }), page("https://x.com/d4", { depth: 4 })];
    expect(hits(pages, [], "click-depth-gt-3")).toEqual(["https://x.com/d4"]);
  });

  it("orphan-in-sitemap fires for sitemap URLs with no inlink from another crawled page", () => {
    const start = page("https://x.com/", { depth: 0, outlinks: ["https://x.com/linked"] });
    const pages = [start, page("https://x.com/linked", { depth: 1 }), page("https://x.com/orphan", { depth: 1 })];
    expect(hits(pages, ["https://x.com/linked", "https://x.com/orphan"], "orphan-in-sitemap")).toEqual(["https://x.com/orphan"]);
  });

  it("orphan-in-sitemap does not flag the start page", () => {
    const start = page("https://x.com/", { depth: 0 });
    expect(hits([start], ["https://x.com/"], "orphan-in-sitemap")).toEqual([]);
  });

  it("redirect-loop fires on a chain that revisits a URL", () => {
    const loop = page("https://x.com/l", { redirectChain: ["https://x.com/m", "https://x.com/l"], finalUrl: "https://x.com/l" });
    const ok = page("https://x.com/o", { redirectChain: ["https://x.com/p"] });
    expect(hits([loop, ok], [], "redirect-loop")).toEqual(["https://x.com/l"]);
  });

  it("sitemap-url-not-200 fires on sitemap URLs that redirect or error", () => {
    const pages = [page("https://x.com/r", { statusCode: 301 }), page("https://x.com/ok")];
    expect(hits(pages, ["https://x.com/r", "https://x.com/ok"], "sitemap-url-not-200")).toEqual(["https://x.com/r"]);
  });

  it("sitemap-url-noncanonical fires when canonical differs from the URL", () => {
    const pages = [page("https://x.com/a", { canonical: "https://x.com/b" }), page("https://x.com/b")];
    expect(hits(pages, ["https://x.com/a", "https://x.com/b"], "sitemap-url-noncanonical")).toEqual(["https://x.com/a"]);
  });

  it("hreflang-invalid-code accepts BCP 47 forms and rejects junk", () => {
    const ok = page("https://x.com/a", { hreflang: [{ lang: "en-ae", href: "https://x.com/a" }, { lang: "x-default", href: "https://x.com/a" }, { lang: "ar", href: "https://x.com/b" }] });
    const bad = page("https://x.com/b", { hreflang: [{ lang: "english", href: "https://x.com/b" }] });
    expect(hits([ok, bad], [], "hreflang-invalid-code")).toEqual(["https://x.com/b"]);
  });

  it("hreflang-self-reference-missing fires when a set omits the page itself", () => {
    const pages = [page("https://x.com/a", { hreflang: [{ lang: "ar", href: "https://x.com/b" }] }), page("https://x.com/b", { hreflang: [{ lang: "en", href: "https://x.com/b" }] })];
    expect(hits(pages, [], "hreflang-self-reference-missing")).toEqual(["https://x.com/a"]);
  });

  it("hreflang-target-not-ok fires when an alternate is noindex or non-200", () => {
    const a = page("https://x.com/a", { hreflang: [{ lang: "ar", href: "https://x.com/b" }] });
    const b = page("https://x.com/b", { statusCode: 404, metaRobots: null });
    expect(hits([a, b], [], "hreflang-target-not-ok")).toEqual(["https://x.com/a"]);
  });
});
