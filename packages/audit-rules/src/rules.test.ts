import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { crawl, type PageRecord } from "@ddseo/crawler";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { runAudit, templateKey, RULES } from "./index.js";

describe("audit rules on the fixture site (each known issue fires once, clean pages stay clean)", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  let findings: ReturnType<typeof runAudit>;
  const urlsFor = (id: string) => findings.filter((f) => f.ruleId === id).flatMap((f) => f.urls.map((u) => u.url.replace(site.origin, ""))).sort();

  beforeAll(async () => {
    site = await startFixtureSite();
    const pages: PageRecord[] = [];
    const s = await crawl({ startUrl: `${site.origin}/`, guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, concurrency: 3, onPage: (p) => { pages.push(p); } });
    findings = runAudit(pages, s.sitemapUrls);
  });
  afterAll(() => site.close());

  const expected: Record<string, string[]> = {
    "http-error-status": ["/missing"],
    "redirect-chain": ["/old"],
    "internal-link-to-redirect": ["/"],
    "broken-internal-link": ["/"],
    "canonical-missing": ["/blog/post-1"],
    "canonical-target-not-ok": ["/blog/post-2"],
    "title-missing": ["/no-title"],
    "title-duplicate": ["/dup-a", "/dup-b"],
    "h1-missing": ["/no-h1"],
    "noindex-in-sitemap": ["/noindex"],
    "hreflang-missing-return": ["/en"],
    "schema-json-invalid": ["/bad-schema"],
  };
  // Rules whose fixture output would be noisy (e.g. every page lacks a meta description); covered in rules-pack.test.ts.
  const UNIT_ONLY = ["meta-description-missing", "meta-description-duplicate", "click-depth-gt-3", "orphan-in-sitemap",
    "redirect-loop", "sitemap-url-not-200", "sitemap-url-noncanonical", "hreflang-invalid-code", "hreflang-self-reference-missing", "hreflang-target-not-ok",
    "url-case-duplicate", "url-trailing-slash-duplicate", "url-param-advice", "ai-bot-meta-noindex",
    "robots-txt-error", "image-alt-missing", "https-mixed-content", "dom-nodes-high", "schema-article-missing", "schema-organization-missing",
    "eeat-author-missing", "eeat-policy-pages-missing", "visible-date-missing", "amp-canonical-mismatch",
    "sitemap-url-blocked-by-robots", "canonical-multiple", "html-size-high", "product-schema-incomplete", "rss-feed-missing",
    "soft-404-suspect", "faq-howto-rich-result-outdated", "breadcrumb-missing", "extract-question-headings-missing",
    "broken-external-link", "security-headers-missing",
    "main-text-missing", "near-duplicate-content", "hreflang-x-default-missing", "url-host-variant-duplicate",
    "answer-too-long", "visible-date-mismatch", "comparison-table-as-image", "sxo-cta-missing", "sxo-contact-route-missing",
    "http-not-redirected-to-https", "ssl-expiry-soon", "summary-block-missing",
    "image-sitemap-missing", "temporary-redirect-persistent",
    "keyword-stuffing-suspected", "thin-page-vs-template", "boilerplate-heavy-page", "agent-key-actions-need-js", "agent-form-fields-unlabelled", "agent-price-not-machine-readable", "variant-url-indexable-duplicate", "thin-collection-page", "arabic-dir-not-rtl", "arabic-lang-missing", "arabic-mixed-numerals", "arabic-font-not-declared"];
  it("covers every rule", () => expect([...Object.keys(expected), ...UNIT_ONLY].sort()).toEqual(RULES.map((r) => r.id).sort()));
  it.each(Object.entries(expected))("%s fires exactly on its fixture", (id, urls) => expect(urlsFor(id)).toEqual(urls));
  it("groups by template", () => {
    expect(templateKey("https://x.com/blog/post-1")).toBe("/blog/*");
    expect(findings.find((f) => f.ruleId === "canonical-missing")?.templateKey).toBe("/blog/*");
  });
});
