import { describe, it, expect } from "vitest";
import { checkHreflang, checkJsonLd, extractJsonLd, linksBack, readLlmsTxt, readMeta } from "./site-tools.js";

describe("site tools (pure)", () => {
  it("schema: valid, missing required, bad JSON, missing context", () => {
    const ok = checkJsonLd([JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "A", url: "https://a.com", logo: "x", sameAs: ["y"] })]);
    expect(ok.errors).toBe(0); expect(ok.types).toEqual(["Organization"]);
    const bad = checkJsonLd([JSON.stringify({ "@context": "https://schema.org", "@type": "Product" }), "{nope", JSON.stringify({ "@type": "Organization", name: "A" })]);
    expect(bad.blocks[0]!.nodes[0]!.issues.some((i) => i.code === "missing_required" && i.prop === "name")).toBe(true);
    expect(bad.blocks[1]!.ok).toBe(false);
    expect(bad.blocks[2]!.nodes[0]!.issues[0]!.code).toBe("missing_context");
    expect(bad.errors).toBeGreaterThanOrEqual(3);
  });
  it("schema: @graph and nested nodes; unknown types are warned, not errors", () => {
    const r = checkJsonLd([JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "q", acceptedAnswer: { "@type": "Answer", text: "a" } }] }, { "@type": "Thing2" }] })]);
    expect(r.types).toEqual(expect.arrayContaining(["FAQPage", "Question", "Thing2"]));
    expect(r.errors).toBe(0); expect(r.warnings).toBeGreaterThan(0);
    expect(extractJsonLd('<script type="application/ld+json"> {"a":1} </script>')).toEqual(['{"a":1}']);
  });
  it("hreflang: ok set, then the usual mistakes", () => {
    const page = "https://x.com/en/";
    const good = `<link rel="canonical" href="${page}"><link rel="alternate" hreflang="en" href="${page}"><link rel="alternate" hreflang="ar" href="https://x.com/ar/"><link rel="alternate" hreflang="x-default" href="${page}">`;
    expect(checkHreflang(good, page).issues).toEqual([]);
    const bad = `<link rel="alternate" hreflang="english" href="/en/"><link rel="alternate" hreflang="ar" href="https://x.com/ar/"><link rel="alternate" hreflang="ar" href="https://x.com/ar2/">`;
    const codes = checkHreflang(bad, page).issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["bad_code", "relative_url", "duplicate_lang", "no_self_reference", "no_x_default"]));
    expect(checkHreflang("<p/>", page).issues[0]!.code).toBe("none_found");
    expect(linksBack(good, "https://x.com/en")).toBe(true); expect(linksBack("<p/>", page)).toBe(false);
  });
  it("meta and llms.txt", () => {
    const m = readMeta('<html lang="ar" dir="rtl"><title>A &amp; B</title><meta name="description" content="d"><meta property="og:image" content="i"><h1>H <b>1</b></h1>');
    expect(m).toMatchObject({ title: "A & B", description: "d", lang: "ar", dir: "rtl", ogImage: "i", h1: "H 1" });
    const l = readLlmsTxt("# Site\n> About us\n\n## Docs\n- [A](https://a.com/a): x\n- [B](https://a.com/b)\n");
    expect(l).toMatchObject({ title: "Site", summary: "About us", links: 2, issues: [] }); expect(l.sections[0]).toEqual({ name: "Docs", links: 2 });
    expect(readLlmsTxt("<html></html>").issues.map((i) => i.code)).toContain("looks_like_html");
  });
});
