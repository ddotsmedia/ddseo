/** Pure analysers for the free mini-tools (plan §2V). No I/O: the controller fetches, these read. Issues are codes, the web app words them in en/ar. */

export type Sev = "error" | "warn";
export interface Issue { code: string; severity: Sev; type?: string; prop?: string; value?: string }

const dec = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? null;

// ---- schema / JSON-LD
const REQUIRED: Record<string, { need: string[]; want: string[] }> = {
  Organization: { need: ["name"], want: ["url", "logo", "sameAs"] },
  LocalBusiness: { need: ["name", "address"], want: ["telephone", "openingHours", "geo", "url"] },
  WebSite: { need: ["name", "url"], want: ["potentialAction"] },
  WebPage: { need: ["name"], want: ["description"] },
  Article: { need: ["headline", "author"], want: ["datePublished", "image", "dateModified"] },
  BlogPosting: { need: ["headline", "author"], want: ["datePublished", "image", "dateModified"] },
  NewsArticle: { need: ["headline", "author"], want: ["datePublished", "image"] },
  Product: { need: ["name"], want: ["image", "offers", "description", "brand"] },
  Offer: { need: ["price", "priceCurrency"], want: ["availability"] },
  FAQPage: { need: ["mainEntity"], want: [] },
  Question: { need: ["name", "acceptedAnswer"], want: [] },
  BreadcrumbList: { need: ["itemListElement"], want: [] },
  Person: { need: ["name"], want: ["url", "sameAs"] },
  SoftwareApplication: { need: ["name"], want: ["applicationCategory", "operatingSystem", "offers"] },
  Event: { need: ["name", "startDate", "location"], want: ["endDate", "offers"] },
  Review: { need: ["reviewRating", "author"], want: ["itemReviewed"] },
};
export interface SchemaNode { type: string; issues: Issue[] }
export interface SchemaBlock { ok: boolean; error?: string; nodes: SchemaNode[] }
export interface SchemaReport { blocks: SchemaBlock[]; types: string[]; errors: number; warnings: number }

function nodesOf(x: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(x)) x.forEach((i) => nodesOf(i, out));
  else if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    if (o["@type"] !== undefined) out.push(o);
    if (o["@graph"]) nodesOf(o["@graph"], out);
    for (const k of ["mainEntity", "offers", "acceptedAnswer", "itemListElement"]) if (o[k] && typeof o[k] === "object") nodesOf(o[k], out);
  }
  return out;
}
const has = (o: Record<string, unknown>, k: string) => { const v = o[k]; return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0); };

export function checkJsonLd(raw: string[]): SchemaReport {
  const blocks: SchemaBlock[] = [], types = new Set<string>();
  let errors = 0, warnings = 0;
  for (const text of raw) {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch (e) { blocks.push({ ok: false, error: String((e as Error).message).slice(0, 160), nodes: [] }); errors++; continue; }
    const nodes: SchemaNode[] = [];
    const list = nodesOf(parsed);
    const ctx = (parsed as { "@context"?: unknown } | null)?.["@context"];
    for (const o of list) {
      for (const t of [o["@type"]].flat()) {
        if (typeof t !== "string") continue;
        types.add(t);
        const issues: Issue[] = [];
        const rule = REQUIRED[t];
        if (rule) {
          for (const p of rule.need) if (!has(o, p)) issues.push({ code: "missing_required", severity: "error", type: t, prop: p });
          for (const p of rule.want) if (!has(o, p)) issues.push({ code: "missing_recommended", severity: "warn", type: t, prop: p });
        } else issues.push({ code: "type_not_checked", severity: "warn", type: t });
        for (const k of Object.keys(o)) if (typeof o[k] === "string" && /^\s*$/.test(o[k] as string)) issues.push({ code: "empty_value", severity: "warn", type: t, prop: k });
        errors += issues.filter((i) => i.severity === "error").length; warnings += issues.filter((i) => i.severity === "warn").length;
        nodes.push({ type: t, issues });
      }
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && ctx === undefined && !(parsed as Record<string, unknown>)["@graph"]) { nodes.unshift({ type: "(block)", issues: [{ code: "missing_context", severity: "error" }] }); errors++; }
    if (!list.length) { nodes.push({ type: "(none)", issues: [{ code: "no_type", severity: "error" }] }); errors++; }
    blocks.push({ ok: true, nodes });
  }
  return { blocks, types: [...types], errors, warnings };
}

export function extractJsonLd(html: string): string[] {
  return [...html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!.trim()).filter(Boolean);
}

// ---- hreflang
export interface HreflangEntry { lang: string; href: string }
export interface HreflangReport { entries: HreflangEntry[]; canonical: string | null; issues: Issue[]; selfListed: boolean; xDefault: boolean }
const LANG_RE = /^(x-default|[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?)$/;
const norm = (u: string) => { try { const x = new URL(u); x.hash = ""; return (x.origin + x.pathname.replace(/\/$/, "") + x.search).toLowerCase(); } catch { return u.toLowerCase(); } };

export function parseHreflang(html: string): { entries: HreflangEntry[]; canonical: string | null } {
  const entries: HreflangEntry[] = []; let canonical: string | null = null;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(m[0], "rel") ?? "").toLowerCase(), href = attr(m[0], "href");
    if (!href) continue;
    if (rel === "canonical") canonical = href;
    if (rel === "alternate" && attr(m[0], "hreflang")) entries.push({ lang: attr(m[0], "hreflang")!, href });
  }
  return { entries, canonical };
}

export function checkHreflang(html: string, pageUrl: string): HreflangReport {
  const { entries, canonical } = parseHreflang(html), issues: Issue[] = [];
  if (!entries.length) issues.push({ code: "none_found", severity: "warn" });
  const seen = new Set<string>(), self = norm(canonical ?? pageUrl);
  for (const e of entries) {
    if (!LANG_RE.test(e.lang)) issues.push({ code: "bad_code", severity: "error", value: e.lang });
    if (!/^https?:\/\//i.test(e.href)) issues.push({ code: "relative_url", severity: "error", value: e.href });
    const k = e.lang.toLowerCase(); if (seen.has(k)) issues.push({ code: "duplicate_lang", severity: "error", value: e.lang }); seen.add(k);
  }
  const selfListed = entries.some((e) => norm(e.href) === self), xDefault = entries.some((e) => e.lang.toLowerCase() === "x-default");
  if (entries.length && !selfListed) issues.push({ code: "no_self_reference", severity: "error" });
  if (entries.length && !xDefault) issues.push({ code: "no_x_default", severity: "warn" });
  if (canonical && norm(canonical) !== norm(pageUrl)) issues.push({ code: "canonical_differs", severity: "warn", value: canonical });
  return { entries, canonical, issues, selfListed, xDefault };
}
/** Does the alternate page list the original back? (hreflang needs return links.) */
export const linksBack = (altHtml: string, originalUrl: string) => parseHreflang(altHtml).entries.some((e) => norm(e.href) === norm(originalUrl));

// ---- title / meta
export interface MetaInfo { title: string; description: string; canonical: string | null; robots: string | null; lang: string | null; dir: string | null; ogTitle: string | null; ogDescription: string | null; ogImage: string | null; h1: string | null }
export function readMeta(html: string): MetaInfo {
  const meta = (key: string, by: "name" | "property") => { for (const m of html.matchAll(/<meta\b[^>]*>/gi)) if ((attr(m[0], by) ?? "").toLowerCase() === key) return attr(m[0], "content"); return null; };
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] ?? "";
  return {
    title: dec(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""), description: dec(meta("description", "name") ?? ""),
    canonical: parseHreflang(html).canonical, robots: meta("robots", "name"), lang: attr(htmlTag, "lang"), dir: attr(htmlTag, "dir"),
    ogTitle: meta("og:title", "property"), ogDescription: meta("og:description", "property"), ogImage: meta("og:image", "property"),
    h1: dec(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]?.replace(/<[^>]+>/g, "") ?? "") || null,
  };
}

// ---- llms.txt
export interface LlmsReport { bytes: number; truncated: boolean; title: string | null; summary: string | null; sections: { name: string; links: number }[]; links: number; issues: Issue[] }
const MAX_LLMS = 20_000;
export function readLlmsTxt(text: string): LlmsReport {
  const t = text.slice(0, MAX_LLMS), lines = t.split(/\r?\n/), issues: Issue[] = [];
  const title = /^#\s+(.+)$/.exec(lines.find((l) => l.trim() !== "") ?? "")?.[1]?.trim() ?? null;
  if (!title) issues.push({ code: "no_h1", severity: "warn" });
  const summary = lines.find((l) => l.startsWith(">"))?.replace(/^>\s*/, "").trim() ?? null;
  if (!summary) issues.push({ code: "no_summary", severity: "warn" });
  const sections: { name: string; links: number }[] = [];
  let links = 0;
  for (const l of lines) {
    const h = /^##\s+(.+)$/.exec(l);
    if (h) sections.push({ name: h[1]!.trim(), links: 0 });
    const n = [...l.matchAll(/\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/g)].length;
    if (n) { links += n; if (sections.length) sections[sections.length - 1]!.links += n; }
  }
  if (!links) issues.push({ code: "no_links", severity: "warn" });
  if (/<html/i.test(t)) issues.push({ code: "looks_like_html", severity: "error" });
  return { bytes: Buffer.byteLength(text), truncated: text.length > MAX_LLMS, title, summary, sections, links, issues };
}
