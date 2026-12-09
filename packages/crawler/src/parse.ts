import * as cheerio from "cheerio";
import type { HreflangLink, SchemaBlock } from "./types.js";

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
      schemaBlocks.push({ valid: true, types });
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
  return {
    title: $("head > title").first().length ? text($("head > title").first().text()) : null,
    metaDescription: $('meta[name="description"]').attr("content")?.trim() ?? null,
    metaRobots: $('meta[name="robots"]').attr("content")?.toLowerCase().trim() ?? null,
    canonical: canonicalHref ? normaliseUrl(canonicalHref, baseUrl) : null,
    h1: $("h1").map((_, el) => text($(el).text())).get().filter(Boolean),
    hreflang,
    schemaBlocks,
    outlinks: [...outlinks],
  };
}

export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const $ = cheerio.load(xml, { xml: true });
  return {
    urls: $("urlset > url > loc").map((_, el) => $(el).text().trim()).get(),
    sitemaps: $("sitemapindex > sitemap > loc").map((_, el) => $(el).text().trim()).get(),
  };
}
