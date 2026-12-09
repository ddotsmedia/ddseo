import { describe, it, expect } from "vitest";
import { parseHtml } from "./parse.js";

describe("page signals (presence and counts only)", () => {
  it("measures answer length under question headings, table-as-image alts and dateModified", () => {
    const article = { "@type": "BlogPosting", dateModified: "2026-12-01" };
    const html = `<html><head><script type="application/ld+json">${JSON.stringify(article)}</script></head><body>` +
      `<h2>What is GEO?</h2><p>${"word ".repeat(70).trim()}</p><h2>Plain heading</h2><p>x</p>` +
      `<h3>Why?</h3><p>Short answer.</p><img src="/t.png" alt="Comparison table of plans"></body></html>`;
    const parsed = parseHtml(html, "https://example.ae/post");
    expect(parsed.signals.questionAnswerWords).toEqual([70, 2]);
    expect(parsed.signals.tableImages).toBe(1);
    expect(parsed.schemaBlocks[0]?.dateModified).toBe("2026-12-01");
  });

  it("counts visible words (no scripts) and gives similar texts close simhashes", () => {
    const body = (extra: string) => `<html><head><script>var x = "lots of words here inside script";</script></head><body><p>${"alpha beta gamma delta epsilon zeta ".repeat(20)} ${extra}</p></body></html>`;
    const a = parseHtml(body("one"), "https://example.ae/a").signals;
    const b = parseHtml(body("two"), "https://example.ae/b").signals;
    expect(a.wordCount).toBe(20 * 6 + 1);
    expect(a.simhash).toMatch(/^[0-9a-f]{16}$/);
    const dist = [...(BigInt("0x" + a.simhash!) ^ BigInt("0x" + b.simhash!)).toString(2)].filter((c) => c === "1").length;
    expect(dist).toBeLessThanOrEqual(12);
  });

  it("counts canonical links and reads Product completeness flags", () => {
    const product = { "@type": "Product", name: "Mug", brand: "X", sku: "S1", offers: { price: "10", priceCurrency: "AED", availability: "https://schema.org/InStock" } };
    const html = `<html><head><link rel="canonical" href="/a"><link rel="canonical" href="/b"><script type="application/ld+json">${JSON.stringify(product)}</script></head><body></body></html>`;
    const parsed = parseHtml(html, "https://example.ae/");
    expect(parsed.signals.canonicalCount).toBe(2);
    expect(parsed.schemaBlocks[0]?.product).toEqual({ offerComplete: true, aggregateRating: false, brand: true, identifier: true });
  });

  it("counts images, missing alt, DOM nodes, tables and question headings", () => {
    const html = `<html><head></head><body><img src="/a.png" alt="a"><img src="/b.png"><h2>Why?</h2><h3>Plain</h3><table><tr><td>1</td></tr></table></body></html>`;
    const s = parseHtml(html, "https://example.ae/").signals;
    expect(s.images).toBe(2);
    expect(s.imagesMissingAlt).toBe(1);
    expect(s.tables).toBe(1);
    expect(s.questionHeadings).toBe(1);
    expect(s.domNodes).toBeGreaterThan(5);
  });

  it("flags http:// subresources only on https pages", () => {
    const html = `<html><head><script src="http://cdn.example.com/x.js"></script></head><body><img src="https://ok.example.com/i.png"></body></html>`;
    expect(parseHtml(html, "https://example.ae/").signals.insecureResources).toEqual(["http://cdn.example.com/x.js"]);
    expect(parseHtml(html, "http://example.ae/").signals.insecureResources).toEqual([]);
  });

  it("detects author, RSS, AMP, time and policy links", () => {
    const html = `<html><head><meta name="author" content="Dr X"><link rel="alternate" type="application/rss+xml" href="/feed"><link rel="amphtml" href="/amp/p"></head>` +
      `<body><time datetime="2026-12-01">1 Dec</time><a href="/about-us">About us</a><a href="/contact">Contact</a><a href="/privacy-policy">Privacy policy</a></body></html>`;
    const s = parseHtml(html, "https://example.ae/post").signals;
    expect(s.authorSignal).toBe(true);
    expect(s.rssFeed).toBe(true);
    expect(s.amphtml).toBe("https://example.ae/amp/p");
    expect(s.timeDatetime).toBe("2026-12-01");
    expect(s.policyLinks).toEqual({ about: true, contact: true, privacy: true });
  });
});
