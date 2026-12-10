import { describe, it, expect } from "vitest";
import type { PageRecord } from "@ddseo/crawler";
import { runAudit } from "./index.js";
import { holdAiActions } from "./engine.js";
import { classifyParam } from "./rules.js";
import type { AuditContext } from "./types.js";

const signals = (): PageRecord["signals"] => ({
  images: 0, imagesMissingAlt: 0, insecureResources: [], domNodes: 0, rssFeed: false, amphtml: null,
  authorSignal: false, policyLinks: { about: false, contact: false, privacy: false }, questionHeadings: 0, tables: 0, timeDatetime: null,
  canonicalCount: 0, wordCount: 500, simhash: null, questionAnswerWords: [], tableImages: 0, summaryBlock: false, ctaCount: 1, formCount: 1,
  boilerplateWords: null, topTerm: null, topTermShare: null, keyActionLinks: null, unlabelledFields: null, priceText: null,
});
const article = [{ valid: true, types: ["BlogPosting"] }];

const page = (url: string, o: Partial<PageRecord> = {}): PageRecord => ({
  url, depth: 1, statusCode: 200, fetchStatus: "ok", redirectChain: [], redirectStatuses: [], finalUrl: url, contentType: "text/html",
  xRobotsTag: null, title: "T", metaDescription: "A description", metaRobots: null, botMetaRobots: {}, signals: signals(), securityHeaders: { hsts: true, csp: true, xContentTypeOptions: true, xFrameOptions: true }, canonical: url, h1: ["H"],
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

  it("url-case-duplicate and url-trailing-slash-duplicate group variants", () => {
    const pages = [page("https://x.com/About"), page("https://x.com/about"), page("https://x.com/pricing/"), page("https://x.com/pricing")];
    expect(hits(pages, [], "url-case-duplicate")).toEqual(["https://x.com/About", "https://x.com/about"]);
    expect(hits(pages, [], "url-trailing-slash-duplicate")).toEqual(["https://x.com/pricing", "https://x.com/pricing/"]);
  });

  it("classifyParam maps session/sort/filter/print/search/tag and ignores pagination", () => {
    expect(classifyParam("PHPSESSID")).toBe("session");
    expect(classifyParam("sort")).toBe("sort");
    expect(classifyParam("color")).toBe("filter");
    expect(classifyParam("print")).toBe("print");
    expect(classifyParam("q")).toBe("search");
    expect(classifyParam("tag")).toBe("tag");
    expect(classifyParam("page")).toBeNull();
  });

  it("url-param-advice flags indexable pages with classified params only", () => {
    const pages = [page("https://x.com/shop?sort=price"), page("https://x.com/blog?page=2"), page("https://x.com/a?sort=x", { metaRobots: "noindex" })];
    expect(hits(pages, [], "url-param-advice")).toEqual(["https://x.com/shop?sort=price"]);
  });

  it("ai-bot-meta-noindex flags per-bot noindex tags only", () => {
    const pages = [page("https://x.com/a", { botMetaRobots: { gptbot: "noindex" } }), page("https://x.com/b", { botMetaRobots: { claudebot: "index" } })];
    expect(hits(pages, [], "ai-bot-meta-noindex")).toEqual(["https://x.com/a"]);
  });

  it("robots-txt-error fires on a 4xx/5xx robots.txt and not on 200 or unknown", () => {
    const start = page("https://x.com/", { depth: 0 });
    const f = (s: number | null) => runAudit([start], [], undefined, s).filter((x) => x.ruleId === "robots-txt-error").flatMap((x) => x.urls.map((u) => u.url));
    expect(f(503)).toEqual(["https://x.com/robots.txt"]);
    expect(f(200)).toEqual([]);
    expect(f(null)).toEqual([]);
  });

  it("image-alt-missing, https-mixed-content and dom-nodes-high read the signals", () => {
    const p = page("https://x.com/a", { signals: { ...signals(), imagesMissingAlt: 2, images: 3, insecureResources: ["http://x.com/s.js"], domNodes: 1600 } });
    expect(hits([p], [], "image-alt-missing")).toEqual(["https://x.com/a"]);
    expect(hits([p], [], "https-mixed-content")).toEqual(["https://x.com/a"]);
    expect(hits([p], [], "dom-nodes-high")).toEqual(["https://x.com/a"]);
  });

  it("schema-article-missing fires on blog paths without Article-type schema", () => {
    const pages = [page("https://x.com/blog/a"), page("https://x.com/blog/b", { schemaBlocks: article }), page("https://x.com/about")];
    expect(hits(pages, [], "schema-article-missing")).toEqual(["https://x.com/blog/a"]);
  });

  it("schema-organization-missing checks the start page only", () => {
    const start = page("https://x.com/", { depth: 0 });
    expect(hits([start], [], "schema-organization-missing")).toEqual(["https://x.com/"]);
    const ok = page("https://x.com/", { depth: 0, schemaBlocks: [{ valid: true, types: ["Organization"] }] });
    expect(hits([ok], [], "schema-organization-missing")).toEqual([]);
  });

  it("eeat-author-missing and visible-date-missing apply to article pages only", () => {
    const pages = [page("https://x.com/p", { schemaBlocks: article }), page("https://x.com/q")];
    expect(hits(pages, [], "eeat-author-missing")).toEqual(["https://x.com/p"]);
    expect(hits(pages, [], "visible-date-missing")).toEqual(["https://x.com/p"]);
  });

  it("eeat-policy-pages-missing reports which of about/contact/privacy no page links", () => {
    const start = page("https://x.com/", { depth: 0, signals: { ...signals(), policyLinks: { about: true, contact: false, privacy: false } } });
    const out = runAudit([start], []).find((f) => f.ruleId === "eeat-policy-pages-missing");
    expect(out?.urls[0]?.detail).toEqual({ missing: ["contact", "privacy"] });
  });

  it("amp-canonical-mismatch fires when the AMP page canonical is not the non-AMP URL", () => {
    const main = page("https://x.com/p", { signals: { ...signals(), amphtml: "https://x.com/amp/p" } });
    const amp = page("https://x.com/amp/p", { canonical: "https://x.com/amp/p" });
    expect(hits([main, amp], [], "amp-canonical-mismatch")).toEqual(["https://x.com/amp/p"]);
  });

  it("sitemap-url-blocked-by-robots fires when a sitemap URL is robots-disallowed", () => {
    const f = runAudit([page("https://x.com/a")], ["https://x.com/a", "https://x.com/b"], undefined, null, ["https://x.com/b"])
      .filter((x) => x.ruleId === "sitemap-url-blocked-by-robots").flatMap((x) => x.urls.map((u) => u.url));
    expect(f).toEqual(["https://x.com/b"]);
  });

  it("canonical-multiple, html-size-high, product-schema-incomplete and rss-feed-missing", () => {
    expect(hits([page("https://x.com/a", { signals: { ...signals(), canonicalCount: 2 } })], [], "canonical-multiple")).toEqual(["https://x.com/a"]);
    expect(hits([page("https://x.com/a", { bytes: 2 * 1024 * 1024 })], [], "html-size-high")).toEqual(["https://x.com/a"]);
    const prod = page("https://x.com/p", { schemaBlocks: [{ valid: true, types: ["Product"], product: { offerComplete: true, aggregateRating: false, brand: true, identifier: false } }] });
    const out = runAudit([prod], []).find((f) => f.ruleId === "product-schema-incomplete");
    expect(out?.urls[0]?.detail).toEqual({ missing: ["identifier", "aggregateRating"] });
    const start = page("https://x.com/", { depth: 0 });
    expect(hits([start], [], "rss-feed-missing")).toEqual(["https://x.com/"]);
  });

  it("soft-404-suspect flags 200 pages titled like errors", () => {
    expect(hits([page("https://x.com/gone", { title: "Page not found" }), page("https://x.com/ok")], [], "soft-404-suspect")).toEqual(["https://x.com/gone"]);
  });

  it("faq-howto-rich-result-outdated flags FAQPage and HowTo markup", () => {
    const pages = [page("https://x.com/f", { schemaBlocks: [{ valid: true, types: ["FAQPage"] }] }), page("https://x.com/a", { schemaBlocks: [{ valid: true, types: ["Article"] }] })];
    expect(hits(pages, [], "faq-howto-rich-result-outdated")).toEqual(["https://x.com/f"]);
  });

  it("breadcrumb-missing and extract-question-headings-missing", () => {
    const deep = page("https://x.com/a/b/c", { depth: 3 });
    expect(hits([deep], [], "breadcrumb-missing")).toEqual(["https://x.com/a/b/c"]);
    const art = page("https://x.com/blog/p", { schemaBlocks: article });
    expect(hits([art], [], "extract-question-headings-missing")).toEqual(["https://x.com/blog/p"]);
  });

  it("broken-external-link fires on 4xx/5xx external targets only (unknown is not broken)", () => {
    const p = page("https://x.com/a", { outlinks: ["https://gone.org/x", "https://down.org/y", "https://ok.org/z"] });
    const ext = new Map<string, number | null>([["https://gone.org/x", 404], ["https://down.org/y", null], ["https://ok.org/z", 200]]);
    const out = runAudit([p], [], undefined, null, [], ext).filter((f) => f.ruleId === "broken-external-link").flatMap((f) => f.urls.map((u) => u.detail));
    expect(out).toEqual([{ link: "https://gone.org/x", status: 404 }]);
  });

  it("security-headers-missing lists absent headers on the start page", () => {
    const start = page("https://x.com/", { depth: 0, securityHeaders: { hsts: true, csp: false, xContentTypeOptions: true, xFrameOptions: false } });
    const out = runAudit([start], []).find((f) => f.ruleId === "security-headers-missing");
    expect(out?.urls[0]?.detail).toEqual({ missing: ["csp", "xFrameOptions"] });
  });

  it("main-text-missing uses the raw-HTML word count", () => {
    const thin = page("https://x.com/t", { signals: { ...signals(), wordCount: 40 } });
    expect(hits([thin, page("https://x.com/ok")], [], "main-text-missing")).toEqual(["https://x.com/t"]);
  });

  it("near-duplicate-content pairs simhash distance <= 3 only", () => {
    const a = page("https://x.com/a", { signals: { ...signals(), simhash: "0000000000000000" } });
    const b = page("https://x.com/b", { signals: { ...signals(), simhash: "0000000000000007" } });
    const c = page("https://x.com/c", { signals: { ...signals(), simhash: "ffffffffffffffff" } });
    expect(hits([a, b, c], [], "near-duplicate-content")).toEqual(["https://x.com/a", "https://x.com/b"]);
  });

  it("hreflang-x-default-missing and url-host-variant-duplicate", () => {
    const h = page("https://x.com/en", { hreflang: [{ lang: "en", href: "https://x.com/en" }] });
    expect(hits([h], [], "hreflang-x-default-missing")).toEqual(["https://x.com/en"]);
    const pages = [page("https://www.x.com/a"), page("https://x.com/a"), page("https://x.com/b")];
    expect(hits(pages, [], "url-host-variant-duplicate")).toEqual(["https://www.x.com/a", "https://x.com/a"]);
  });

  it("answer-too-long, visible-date-mismatch and comparison-table-as-image", () => {
    expect(hits([page("https://x.com/q", { signals: { ...signals(), questionAnswerWords: [40, 75] } })], [], "answer-too-long")).toEqual(["https://x.com/q"]);
    const dated = page("https://x.com/blog/p", {
      schemaBlocks: [{ valid: true, types: ["BlogPosting"], dateModified: "2026-12-01T10:00:00Z" }],
      signals: { ...signals(), timeDatetime: "2026-11-20" },
    });
    expect(hits([dated], [], "visible-date-mismatch")).toEqual(["https://x.com/blog/p"]);
    expect(hits([page("https://x.com/t", { signals: { ...signals(), tableImages: 1 } })], [], "comparison-table-as-image")).toEqual(["https://x.com/t"]);
  });

  it("site probes: http redirect, TLS expiry and summary block", () => {
    const start = page("https://x.com/", { depth: 0 });
    const probe = (p: AuditContext["probes"]) => runAudit([start], [], undefined, null, [], new Map(), p);
    const ids = (f: ReturnType<typeof runAudit>) => f.map((x) => x.ruleId);
    expect(ids(probe({ httpRedirectsToHttps: false }))).toContain("http-not-redirected-to-https");
    expect(ids(probe({ httpRedirectsToHttps: true }))).not.toContain("http-not-redirected-to-https");
    expect(ids(probe({ tlsDaysLeft: 12 }))).toContain("ssl-expiry-soon");
    expect(ids(probe({ tlsDaysLeft: null }))).not.toContain("ssl-expiry-soon");
    const art = page("https://x.com/blog/p", { schemaBlocks: article });
    expect(hits([art], [], "summary-block-missing")).toEqual(["https://x.com/blog/p"]);
  });

  it("image-sitemap-missing needs many images, a read sitemap and zero image entries", () => {
    const start = page("https://x.com/", { depth: 0, signals: { ...signals(), images: 12 } });
    const f = (n: number | null) => runAudit([start], ["https://x.com/"], undefined, null, [], new Map(), { sitemapImageCount: n }).map((x) => x.ruleId);
    expect(f(0)).toContain("image-sitemap-missing");
    expect(f(5)).not.toContain("image-sitemap-missing");
    expect(f(null)).not.toContain("image-sitemap-missing");
  });

  it("temporary-redirect-persistent fires for 302/307 seen in 3+ crawls, not for 301 or fewer crawls", () => {
    const temp = page("https://x.com/t", { redirectChain: ["https://x.com/u"], redirectStatuses: [302], finalUrl: "https://x.com/u" });
    const perm = page("https://x.com/p", { redirectChain: ["https://x.com/u"], redirectStatuses: [301], finalUrl: "https://x.com/u" });
    const runs = new Map([["https://x.com/t", 3], ["https://x.com/p", 5]]);
    const out = runAudit([temp, perm], [], undefined, null, [], new Map(), { tempRedirectRuns: runs }).filter((x) => x.ruleId === "temporary-redirect-persistent").flatMap((x) => x.urls.map((u) => u.url));
    expect(out).toEqual(["https://x.com/t"]);
    const few = runAudit([temp], [], undefined, null, [], new Map(), { tempRedirectRuns: new Map([["https://x.com/t", 2]]) }).map((x) => x.ruleId);
    expect(few).not.toContain("temporary-redirect-persistent");
  });

  it("holdAiActions holds only on pages named by a high/critical indexability blocker", () => {
    const pages = [page("https://x.com/broken", { statusCode: 500 }), page("https://x.com/fine")];
    const findings = runAudit(pages, []);
    expect(holdAiActions(findings, "https://x.com/broken").held).toBe(true);
    expect(holdAiActions(findings, "https://x.com/broken").blockers[0]?.ruleId).toBe("http-error-status");
    expect(holdAiActions(findings, "https://x.com/fine")).toEqual({ held: false, blockers: [] });
  });

  it("hreflang-target-not-ok fires when an alternate is noindex or non-200", () => {
    const a = page("https://x.com/a", { hreflang: [{ lang: "ar", href: "https://x.com/b" }] });
    const b = page("https://x.com/b", { statusCode: 404, metaRobots: null });
    expect(hits([a, b], [], "hreflang-target-not-ok")).toEqual(["https://x.com/a"]);
  });
});

describe("SXO conversion checks (commercial pages only)", () => {
  it("sxo-cta-missing and sxo-contact-route-missing fire on commercial pages without a CTA or contact route", () => {
    const sig = { ...signals(), ctaCount: 0, formCount: 0 };
    const pages = [
      page("https://x.com/services/seo", { signals: sig }),
      page("https://x.com/blog/post", { signals: sig }),
      page("https://x.com/pricing", { signals: { ...sig, ctaCount: 2, formCount: 1 } }),
    ];
    expect(hits(pages, [], "sxo-cta-missing")).toEqual(["https://x.com/services/seo"]);
    expect(hits(pages, [], "sxo-contact-route-missing")).toEqual(["https://x.com/services/seo"]);
  });
});
