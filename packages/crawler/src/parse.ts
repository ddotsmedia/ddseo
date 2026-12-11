import * as cheerio from "cheerio";
import type { HreflangLink, PageSignals, SchemaBlock } from "./types.js";

/** Conversion wording for SXO checks (presence only; not a quality score). */
const CTA_WORDS = /\b(buy|book|order|contact|get (a )?quote|request|call|whatsapp|sign ?up|get started|subscribe|start (your )?(free )?trial|add to cart|enquire|inquire)\b/i;

function countCtas($: cheerio.CheerioAPI): number {
  let n = 0;
  $("a, button, input[type=submit]").each((_, el) => {
    const label = `${$(el).text()} ${$(el).attr("value") ?? ""}`;
    if (CTA_WORDS.test(label)) n++;
  });
  return n;
}

const STOP = new Set("this that with from your have will been were they their there which about would could should into than then them these those what when where while also more most such only other some very just over under between after before because through during each many much both same being does doing done here there than too can may might must our out for and the are was has had not but you all any his her its who how why كان هذا هذه التي الذي على إلى عن من في مع أو ثم كل قد لقد هل ما لا".split(" "));
/** Most frequent content word and its share; null when there is too little text to say anything. */
export function topTermOf(words: string[]): { term: string; share: number } | null {
  const content = words.filter((w) => w.length >= 4 && !STOP.has(w) && !/^[0-9]+$/.test(w));
  if (content.length < 150) return null;
  const c = new Map<string, number>();
  for (const w of content) c.set(w, (c.get(w) ?? 0) + 1);
  const [term, n] = [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
  return { term, share: n / content.length };
}
const PRICE = /(?:[$€£] ?[0-9][0-9,.]*|[0-9][0-9,.]* ?(?:aed|usd|eur|gbp|sar|qar|kwd|dhs?|درهم|ريال)(?![a-z])|(?:aed|usd|eur|gbp|sar|qar|kwd|dhs?) ?[0-9][0-9,.]*)/i;

export function emptySignals(): PageSignals {
  return {
    images: 0, imagesMissingAlt: 0, insecureResources: [], domNodes: 0, rssFeed: false, amphtml: null,
    authorSignal: false, policyLinks: { about: false, contact: false, privacy: false }, questionHeadings: 0, tables: 0, timeDatetime: null,
    canonicalCount: 0, wordCount: 0, simhash: null, questionAnswerWords: [], tableImages: 0, summaryBlock: false, ctaCount: 0, formCount: 0, generator: null, boilerplateWords: null, topTerm: null, topTermShare: null, keyActionLinks: null, unlabelledFields: null, priceText: null,
  };
}

/** 64-bit simhash over 3-word shingles. Deterministic; near-identical texts differ in few bits. */
export function simhash(words: string[]): string | null {
  if (words.length < 3) return null;
  const v = new Array<number>(64).fill(0);
  for (let i = 0; i + 3 <= words.length; i++) {
    const h = createHash("sha256").update(words.slice(i, i + 3).join(" ")).digest();
    for (let b = 0; b < 64; b++) v[b]! += (h[Math.floor(b / 8)]! >> (b % 8)) & 1 ? 1 : -1;
  }
  let hex = "";
  for (let nib = 15; nib >= 0; nib--) {
    let n = 0;
    for (let k = 0; k < 4; k++) if (v[nib * 4 + k]! > 0) n |= 1 << k;
    hex += n.toString(16);
  }
  return hex;
}
import { AI_BOTS } from "./ai-bots.js";
import { createHash } from "node:crypto";
import { arabicSignals } from "./arabic.js";

export function normaliseUrl(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

export function parseHtml(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const text = (s: string) => s.replace(/\s+/g, " ").trim();
  const canonicalHref = $('link[rel="canonical"]').first().attr("href");
  const hreflang: HreflangLink[] = [];
  $('link[rel="alternate"][hreflang]').each((_, el) => {
    const href = normaliseUrl($(el).attr("href") ?? "", baseUrl);
    const lang = ($(el).attr("hreflang") ?? "").toLowerCase();
    if (href && lang) hreflang.push({ lang, href });
  });
  const schemaBlocks: SchemaBlock[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text();
    try {
      const data = JSON.parse(raw);
      const items = Array.isArray(data) ? data : data?.["@graph"] ?? [data];
      const types = items.flatMap((i: any) => (i?.["@type"] ? [].concat(i["@type"]) : [])).map(String);
      const dateModified: unknown = items.find((i: any) => ([] as any[]).concat(i?.["@type"] ?? []).some((t: string) => /^(Article|BlogPosting|NewsArticle)$/.test(t)))?.dateModified;
      const product: any = items.find((i: any) => ([] as any[]).concat(i?.["@type"] ?? []).includes("Product"));
      const offer = product ? ([] as any[]).concat(product.offers ?? [])[0] : undefined;
      schemaBlocks.push({
        valid: true, types, ...(typeof dateModified === "string" ? { dateModified } : {}),
        ...(product ? {
          product: {
            offerComplete: !!(offer?.price != null && offer?.priceCurrency && offer?.availability),
            aggregateRating: !!product.aggregateRating,
            brand: !!product.brand,
            identifier: !!(product.gtin || product.gtin8 || product.gtin12 || product.gtin13 || product.gtin14 || product.sku || product.mpn),
          },
        } : {}),
      });
    } catch (e) {
      schemaBlocks.push({ valid: false, types: [], error: (e as Error).message.slice(0, 200) });
    }
  });
  const outlinks = new Set<string>();
  $("a[href]").each((_, el) => {
    const rel = ($(el).attr("rel") ?? "").toLowerCase();
    if (rel.includes("nofollow")) return;
    const u = normaliseUrl($(el).attr("href")!, baseUrl);
    if (u) outlinks.add(u);
  });
  const aiNames = new Set<string>(AI_BOTS.map((b) => b.toLowerCase()));
  const botMetaRobots: Record<string, string> = {};
  $("meta[name]").each((_, el) => {
    const n = ($(el).attr("name") ?? "").toLowerCase().trim();
    if (aiNames.has(n)) botMetaRobots[n] = ($(el).attr("content") ?? "").toLowerCase().trim();
  });
  const httpsBase = baseUrl.startsWith("https://");
  const textDoc = cheerio.load(html);
  textDoc("script, style, noscript").remove();
  const textWords = textDoc("body").text().toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const boiler = cheerio.load(html);
  boiler("script, style, noscript").remove();
  const boilerplateWords = boiler("header, nav, footer, aside").filter((_, el) => boiler(el).parents("header, nav, footer, aside, main, article").length === 0).map((_, el) => boiler(el).text()).get().join(" ").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).length;
  const top = topTermOf(textWords);
  const hrefs = $("a[href]").map((_, el) => `${($(el).attr("href") ?? "").toLowerCase()} ${text($(el).text()).toLowerCase()}`).get();
  const hasAction = (re: RegExp) => hrefs.some((h) => re.test(h));
  const unlabelledFields = $("input, select, textarea").filter((_, el) => {
    const t = ($(el).attr("type") ?? "text").toLowerCase();
    if (["hidden", "submit", "button", "image", "reset"].includes(t)) return false;
    const id = $(el).attr("id");
    return !($(el).attr("aria-label") || $(el).attr("aria-labelledby") || $(el).attr("title") || (id && $(`label[for="${id}"]`).length) || $(el).closest("label").length);
  }).length;
  const insecureResources = $("img[src], script[src], link[rel=stylesheet][href], iframe[src], video[src], audio[src]")
    .map((_, el) => normaliseUrl($(el).attr("src") ?? $(el).attr("href") ?? "", baseUrl)).get()
    .filter((u): u is string => !!u && httpsBase && u.startsWith("http://"));
  const policy = $("a[href]").map((_, el) => `${$(el).attr("href")} ${$(el).text()}`.toLowerCase()).get();
  const signals: PageSignals = {
    images: $("img").length,
    imagesMissingAlt: $("img:not([alt])").length,
    insecureResources: [...new Set(insecureResources)],
    domNodes: $("*").length,
    rssFeed: $('link[rel="alternate"][type="application/rss+xml"], link[rel="alternate"][type="application/atom+xml"]').length > 0,
    amphtml: $('link[rel="amphtml"]').attr("href") ? normaliseUrl($('link[rel="amphtml"]').attr("href")!, baseUrl) : null,
    authorSignal: $('meta[name="author"], link[rel="author"], [itemprop="author"]').length > 0,
    policyLinks: {
      about: policy.some((s) => /\/about|about us/.test(s)),
      contact: policy.some((s) => /\/contact|contact us/.test(s)),
      privacy: policy.some((s) => /\/privacy|privacy policy/.test(s)),
    },
    questionHeadings: $("h2, h3").filter((_, el) => text($(el).text()).endsWith("?")).length,
    tables: $("table").length,
    timeDatetime: $("time[datetime]").first().attr("datetime") ?? null,
    canonicalCount: $('link[rel="canonical"]').length,
    wordCount: textWords.length,
    simhash: simhash(textWords),
    questionAnswerWords: $("h2, h3").toArray().flatMap((el) => {
      const h = $(el);
      if (!text(h.text()).endsWith("?")) return [];
      const p = h.nextUntil("h1, h2, h3").filter("p").first();
      return p.length ? [text(p.text()).split(" ").filter(Boolean).length] : [];
    }),
    tableImages: $("img[alt]").filter((_, el) => /table|comparison/i.test($(el).attr("alt") ?? "")).length,
    ctaCount: countCtas($),
    formCount: $("form").length,
    boilerplateWords, topTerm: top?.term ?? null, topTermShare: top ? top.share : null,
    keyActionLinks: { contact: hasAction(/contact|اتصل|تواصل/), pricing: hasAction(/pricing|prices|plans|الأسعار|أسعار/), booking: hasAction(/book|booking|reserve|appointment|احجز|حجز/), product: hasAction(/[/](products?|shop|store|collections?)([/?#]|$)|shop now|buy now|تسوق/) },
    unlabelledFields, priceText: PRICE.test(textDoc("body").text()),
    arabic: arabicSignals({ htmlLang: $("html").attr("lang") ?? null, htmlDir: $("html").attr("dir") ?? null, bodyDir: $("body").attr("dir") ?? null, text: textDoc("body").text(), fontCss: `${$("style").map((_, el) => $(el).text()).get().join(" ")} ${$("link[href]").map((_, el) => $(el).attr("href") ?? "").get().filter((h) => /font|css/i.test(h)).join(" ")}` }),
    generator: $('meta[name="generator" i]').first().attr("content")?.trim() || null,
    summaryBlock: $('[class*="summary" i], [id*="summary" i], [class*="takeaway" i], [id*="tldr" i], [class*="key-points" i]').length > 0,
  };
  return {
    signals,
    title: $("head > title").first().length ? text($("head > title").first().text()) : null,
    metaDescription: $('meta[name="description"]').attr("content")?.trim() ?? null,
    metaRobots: $('meta[name="robots"]').attr("content")?.toLowerCase().trim() ?? null,
    botMetaRobots,
    canonical: canonicalHref ? normaliseUrl(canonicalHref, baseUrl) : null,
    h1: $("h1").map((_, el) => text($(el).text())).get().filter(Boolean),
    hreflang,
    schemaBlocks,
    outlinks: [...outlinks],
  };
}

export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[]; imageCount: number } {
  const $ = cheerio.load(xml, { xml: true });
  return {
    imageCount: (xml.match(/<image:loc[\s>]/g) ?? []).length,
    urls: $("urlset > url > loc").map((_, el) => $(el).text().trim()).get(),
    sitemaps: $("sitemapindex > sitemap > loc").map((_, el) => $(el).text().trim()).get(),
  };
}
