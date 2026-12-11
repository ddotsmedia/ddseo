import { describe, it, expect } from "vitest";
import { parseHtml, type PageRecord } from "@ddseo/crawler";
import { runAudit } from "./index.js";

const AR = "هذا نص عربي طويل يتحدث عن خدمات الشركة ومنتجاتها وأسعارها وطرق التواصل معها وساعات العمل والفروع المتاحة في المدينة ".repeat(3);
const mk = (url: string, html: string): PageRecord => {
  const parsed = parseHtml(html, url);
  return { url, depth: 1, statusCode: 200, fetchStatus: "ok", redirectChain: [], redirectStatuses: [], finalUrl: url, contentType: "text/html", xRobotsTag: null, title: parsed.title, metaDescription: parsed.metaDescription, metaRobots: parsed.metaRobots, botMetaRobots: {}, signals: parsed.signals, securityHeaders: { hsts: true, csp: true, xContentTypeOptions: true, xFrameOptions: true }, canonical: null, h1: parsed.h1, hreflang: [], schemaBlocks: [], outlinks: [], bytes: 10, sha256: null, fetchedAt: "2026-12-11T00:00:00Z" } as PageRecord;
};
const hits = (pages: PageRecord[], rule: string) => runAudit(pages, []).filter((f) => f.ruleId === rule).flatMap((f) => f.urls.map((u) => u.url));

describe("Arabic-first rules", () => {
  const good = mk("https://x.com/ar/good", `<html lang="ar-AE" dir="rtl"><head><title>t</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo&display=swap"></head><body><h1>x</h1><p>${AR}</p></body></html>`);
  const bad = mk("https://x.com/ar/bad", `<html><head><title>t</title></head><body><h1>x</h1><p>${AR} ٢٠٢٤ ١٢٣ ٤٥٦ 2024 123 456</p></body></html>`);
  const english = mk("https://x.com/en/page", `<html lang="en"><head><title>t</title></head><body><h1>x</h1><p>${"This is an english page about services. ".repeat(10)}</p></body></html>`);
  const old = { ...mk("https://x.com/ar/old", "<html><body><p>x</p></body></html>"), signals: { ...good.signals, arabic: undefined } } as PageRecord;
  it("flags Arabic pages missing dir, lang, font and with mixed numerals; leaves good, English and not-yet-measured pages alone", () => {
    const pages = [good, bad, english, old];
    expect(hits(pages, "arabic-dir-not-rtl")).toEqual(["https://x.com/ar/bad"]);
    expect(hits(pages, "arabic-lang-missing")).toEqual(["https://x.com/ar/bad"]);
    expect(hits(pages, "arabic-mixed-numerals")).toEqual(["https://x.com/ar/bad"]);
    expect(hits(pages, "arabic-font-not-declared")).toEqual(["https://x.com/ar/bad"]);
  });
  it("measures the signals", () => {
    expect(good.signals.arabic).toMatchObject({ htmlLang: "ar-ae", htmlDir: "rtl", fontDeclared: true });
    expect(good.signals.arabic!.arabicShare).toBeGreaterThan(0.9);
    expect(english.signals.arabic!.arabicShare).toBe(0);
  });
});
