import * as cheerio from "cheerio";

/** Structure of a page or pasted HTML draft for the content checker (shape matches DraftDoc in @ddseo/shared). */
export function extractDoc(html: string) {
  const $ = cheerio.load(html);
  const text = (s: string) => s.replace(/\s+/g, " ").trim();
  const schemaTypes: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => { try { const d = JSON.parse($(el).text()); for (const i of Array.isArray(d) ? d : d?.["@graph"] ?? [d]) for (const t of ([] as unknown[]).concat(i?.["@type"] ?? [])) schemaTypes.push(String(t)); } catch { /* invalid JSON-LD is reported by the audit rules */ } });
  $("script, style, noscript").remove();
  const root = $("main, article").first().length ? $("main, article").first() : $("body");
  const headings = root.find("h1, h2, h3, h4").toArray().map((el) => {
    const h = $(el), p = h.nextUntil("h1, h2, h3, h4").filter("p").first(), para = p.length ? text(p.text()) : null;
    return { level: Number(el.tagName.slice(1)), text: text(h.text()), firstPara: para, firstParaWords: para ? para.split(" ").filter(Boolean).length : null };
  }).filter((h) => h.text);
  const firstH1 = root.find("h1").first();
  const opening = (firstH1.length ? firstH1.nextAll("p").first() : root.find("p").first());
  const body = text(root.text());
  return {
    lang: $("html").attr("lang")?.toLowerCase() ?? null, dir: $("html").attr("dir")?.toLowerCase() ?? $("body").attr("dir")?.toLowerCase() ?? null,
    title: $("head > title").first().length ? text($("head > title").first().text()) : (firstH1.length ? text(firstH1.text()) : null),
    headings, h1Count: root.find("h1").length, openingPara: opening.length ? text(opening.text()) : null,
    text: body, wordCount: body.split(" ").filter(Boolean).length, schemaTypes,
    hasList: root.find("ul, ol").length > 0, hasOrderedList: root.find("ol").length > 0, hasTable: root.find("table").length > 0,
    priceText: /(?:[$€£] ?\d|\d ?(?:aed|usd|eur|gbp|sar|درهم|ريال)|(?:aed|usd|eur|gbp|sar) ?\d)/i.test(body),
  };
}
