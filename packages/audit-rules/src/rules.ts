import type { PageRecord } from "@ddseo/crawler";
import type { Rule, AuditContext, RuleHit } from "./types.js";

const htmlOk = (p: PageRecord) => p.fetchStatus === "ok" && p.statusCode === 200 && (p.contentType ?? "").includes("html");
const byFinal = (ctx: AuditContext) => {
  const m = new Map<string, PageRecord>();
  for (const p of ctx.pages.values()) { m.set(p.url, p); if (p.fetchStatus === "ok") m.set(p.finalUrl, p); }
  return m;
};
const isNoindex = (p: PageRecord) => /noindex/.test(`${p.metaRobots ?? ""} ${p.xRobotsTag ?? ""}`.toLowerCase());
const indexableHtml = (p: PageRecord) => htmlOk(p) && p.redirectChain.length === 0 && !isNoindex(p);

const BASE_RULES: Rule[] = [
  {
    id: "http-error-status", version: 1, severity: "high", confidence: 1, title: "Pages return 4xx or 5xx",
    recommendation: "Restore the page, or redirect it to the closest equivalent and update links pointing to it.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => p.fetchStatus === "ok" && (p.statusCode ?? 0) >= 400)
      .map((p) => ({ url: p.url, detail: { status: p.statusCode } })),
  },
  {
    id: "redirect-chain", version: 1, severity: "medium", confidence: 1, title: "Redirect chains (2+ hops)",
    recommendation: "Point the first URL directly at the final destination.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => p.redirectChain.length >= 2)
      .map((p) => ({ url: p.url, detail: { hops: p.redirectChain } })),
  },
  {
    id: "internal-link-to-redirect", version: 1, severity: "low", confidence: 1, title: "Internal links point to redirecting URLs",
    recommendation: "Update the links to the final destination URL.",
    check: (ctx) => {
      const hits = [];
      for (const p of ctx.pages.values()) for (const l of p.outlinks) {
        const t = ctx.pages.get(l);
        if (t && t.redirectChain.length > 0) hits.push({ url: p.url, detail: { link: l, target: t.finalUrl } });
      }
      return hits;
    },
  },
  {
    id: "broken-internal-link", version: 1, severity: "high", confidence: 1, title: "Internal links to error pages",
    recommendation: "Fix or remove links that lead to 4xx/5xx pages.",
    check: (ctx) => {
      const hits = [];
      for (const p of ctx.pages.values()) for (const l of p.outlinks) {
        const t = ctx.pages.get(l);
        if (t && t.fetchStatus === "ok" && (t.statusCode ?? 0) >= 400) hits.push({ url: p.url, detail: { link: l, status: t.statusCode } });
      }
      return hits;
    },
  },
  {
    id: "canonical-missing", version: 1, severity: "medium", confidence: 0.9, title: "Indexable pages without a canonical tag",
    recommendation: "Add a self-referencing rel=canonical on each indexable page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && !p.canonical).map((p) => ({ url: p.url })),
  },
  {
    id: "canonical-target-not-ok", version: 1, severity: "high", confidence: 1, title: "Canonical points to an error, redirect or noindex page",
    recommendation: "Point the canonical at a 200, indexable URL (usually the page itself).",
    check: (ctx) => {
      const idx = byFinal(ctx);
      return [...ctx.pages.values()].filter((p) => htmlOk(p) && p.canonical && p.canonical !== p.finalUrl).flatMap((p) => {
        const t = ctx.pages.get(p.canonical!) ?? idx.get(p.canonical!);
        if (!t) return []; // not crawled: no evidence either way
        const bad = t.fetchStatus !== "ok" || (t.statusCode ?? 0) >= 300 || t.redirectChain.length > 0 || isNoindex(t);
        return bad ? [{ url: p.url, detail: { canonical: p.canonical, targetStatus: t.statusCode, targetRedirects: t.redirectChain.length } }] : [];
      });
    },
  },
  {
    id: "title-missing", version: 1, severity: "high", confidence: 1, title: "Pages without a <title>",
    recommendation: "Write a unique, descriptive title for each page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && !p.title).map((p) => ({ url: p.url })),
  },
  {
    id: "title-duplicate", version: 1, severity: "medium", confidence: 0.9, title: "Duplicate titles across pages",
    recommendation: "Make each title describe its own page.",
    check: (ctx) => {
      const groups = new Map<string, string[]>();
      for (const p of ctx.pages.values()) if (indexableHtml(p) && p.title) {
        const k = p.title.trim().toLowerCase();
        groups.set(k, [...(groups.get(k) ?? []), p.url]);
      }
      return [...groups.entries()].filter(([, u]) => u.length > 1).flatMap(([title, urls]) => urls.map((url) => ({ url, detail: { title, sharedWith: urls.filter((x) => x !== url) } })));
    },
  },
  {
    id: "h1-missing", version: 1, severity: "low", confidence: 0.9, title: "Indexable pages without an H1",
    recommendation: "Add one H1 that states the page's main topic.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.h1.length === 0).map((p) => ({ url: p.url })),
  },
  {
    id: "noindex-in-sitemap", version: 1, severity: "medium", confidence: 1, title: "Noindex pages listed in the XML sitemap",
    recommendation: "Remove noindex pages from the sitemap, or remove noindex if the page should rank.",
    check: (ctx) => [...ctx.sitemapUrls].map((u) => ctx.pages.get(u)).filter((p): p is PageRecord => !!p && htmlOk(p) && isNoindex(p))
      .map((p) => ({ url: p.url, detail: { robots: p.metaRobots ?? p.xRobotsTag } })),
  },
  {
    id: "hreflang-missing-return", version: 1, severity: "medium", confidence: 0.95, title: "Hreflang alternates without a return link",
    recommendation: "Each alternate must link back with hreflang to the referring page.",
    check: (ctx) => {
      const hits = [];
      for (const p of ctx.pages.values()) for (const alt of p.hreflang) {
        if (alt.href === p.finalUrl) continue;
        const t = ctx.pages.get(alt.href);
        if (!t || !htmlOk(t)) continue; // no evidence
        if (!t.hreflang.some((b) => b.href === p.finalUrl)) hits.push({ url: p.url, detail: { alternate: alt.href, lang: alt.lang } });
      }
      return hits;
    },
  },
  {
    id: "schema-json-invalid", version: 1, severity: "medium", confidence: 1, title: "Structured data that is not valid JSON",
    recommendation: "Fix the JSON-LD syntax. Valid syntax is required but does not guarantee rich-result eligibility.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => p.schemaBlocks.some((b) => !b.valid))
      .map((p) => ({ url: p.url, detail: { errors: p.schemaBlocks.filter((b) => !b.valid).map((b) => b.error) } })),
  },
  {
    id: "meta-description-missing", version: 1, severity: "medium", confidence: 1, title: "Indexable pages without a meta description",
    recommendation: "Write a unique meta description that summarises the page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && !p.metaDescription).map((p) => ({ url: p.url })),
  },
  {
    id: "meta-description-duplicate", version: 1, severity: "low", confidence: 0.9, title: "Duplicate meta descriptions across pages",
    recommendation: "Make each meta description describe its own page.",
    check: (ctx) => {
      const groups = new Map<string, string[]>();
      for (const p of ctx.pages.values()) if (indexableHtml(p) && p.metaDescription) {
        const k = p.metaDescription.trim().toLowerCase();
        groups.set(k, [...(groups.get(k) ?? []), p.url]);
      }
      return [...groups.values()].filter((u) => u.length > 1).flatMap((urls) => urls.map((url) => ({ url, detail: { sharedWith: urls.filter((x) => x !== url) } })));
    },
  },
  {
    id: "click-depth-gt-3", version: 1, severity: "low", confidence: 0.9, title: "Indexable pages more than 3 clicks from the start page",
    recommendation: "Link the page from a shallower hub page so it is reachable within 3 clicks.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.depth > 3).map((p) => ({ url: p.url, detail: { depth: p.depth } })),
  },
  {
    id: "orphan-in-sitemap", version: 1, severity: "medium", confidence: 0.9, title: "Indexable sitemap URLs with no internal links from crawled pages",
    recommendation: "Link the page from at least one crawlable page, or remove it from the sitemap.",
    check: (ctx) => {
      const inlinked = new Set<string>();
      for (const p of ctx.pages.values()) for (const l of p.outlinks) if (l !== p.url) inlinked.add(l);
      return [...ctx.sitemapUrls].map((u) => ctx.pages.get(u)).filter((p): p is PageRecord => !!p && indexableHtml(p) && !inlinked.has(p.url) && p.depth > 0)
        .map((p) => ({ url: p.url }));
    },
  },
  {
    id: "redirect-loop", version: 1, severity: "high", confidence: 1, title: "Redirect loops",
    recommendation: "Remove the circular redirect so the URL resolves to one final page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => new Set(p.redirectChain).size < p.redirectChain.length || p.redirectChain.includes(p.url))
      .map((p) => ({ url: p.url, detail: { hops: p.redirectChain } })),
  },
  {
    id: "sitemap-url-not-200", version: 1, severity: "medium", confidence: 1, title: "Sitemap URLs that do not return 200",
    recommendation: "List only URLs that return 200 directly, not redirects or errors.",
    check: (ctx) => [...ctx.sitemapUrls].map((u) => ctx.pages.get(u)).filter((p): p is PageRecord => !!p && p.fetchStatus === "ok" && (p.statusCode ?? 0) !== 200)
      .map((p) => ({ url: p.url, detail: { status: p.statusCode } })),
  },
  {
    id: "sitemap-url-noncanonical", version: 1, severity: "low", confidence: 0.9, title: "Sitemap URLs whose canonical points elsewhere",
    recommendation: "List only the canonical URL of each page in the sitemap.",
    check: (ctx) => [...ctx.sitemapUrls].map((u) => ctx.pages.get(u)).filter((p): p is PageRecord => !!p && htmlOk(p) && !!p.canonical && p.canonical !== p.finalUrl)
      .map((p) => ({ url: p.url, detail: { canonical: p.canonical } })),
  },
  {
    id: "hreflang-invalid-code", version: 1, severity: "medium", confidence: 1, title: "Hreflang values that are not valid language codes",
    recommendation: "Use BCP 47 codes such as en, ar, en-AE, ar-AE, or x-default.",
    check: (ctx) => {
      const valid = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/;
      return [...ctx.pages.values()].filter((p) => p.hreflang.some((h) => !valid.test(h.lang)))
        .map((p) => ({ url: p.url, detail: { codes: p.hreflang.filter((h) => !valid.test(h.lang)).map((h) => h.lang) } }));
    },
  },
  {
    id: "hreflang-self-reference-missing", version: 1, severity: "medium", confidence: 0.95, title: "Hreflang sets without a self-reference",
    recommendation: "Include the page itself in its hreflang set.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.hreflang.length > 0 && !p.hreflang.some((h) => h.href === p.finalUrl))
      .map((p) => ({ url: p.url })),
  },
  {
    id: "hreflang-target-not-ok", version: 1, severity: "high", confidence: 1, title: "Hreflang alternates pointing to error, redirect or noindex pages",
    recommendation: "Point hreflang alternates at 200, indexable URLs.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p)).flatMap((p) => p.hreflang.flatMap((alt) => {
      if (alt.href === p.finalUrl) return [];
      const t = ctx.pages.get(alt.href);
      if (!t) return [];
      const bad = t.fetchStatus !== "ok" || (t.statusCode ?? 0) !== 200 || t.redirectChain.length > 0 || isNoindex(t);
      return bad ? [{ url: p.url, detail: { alternate: alt.href, targetStatus: t.statusCode } }] : [];
    })),
  },
  {
    id: "url-case-duplicate", version: 1, severity: "medium", confidence: 0.9, title: "URLs that differ only by letter case",
    recommendation: "Use one lowercase URL per page and 301 the others to it.",
    check: (ctx) => groupDistinct([...ctx.pages.values()].filter(htmlOk), (p) => p.url.toLowerCase()),
  },
  {
    id: "url-trailing-slash-duplicate", version: 1, severity: "medium", confidence: 0.9, title: "URLs that differ only by a trailing slash",
    recommendation: "Pick one trailing-slash form and redirect the other to it.",
    check: (ctx) => groupDistinct([...ctx.pages.values()].filter(htmlOk), (p) => {
      const u = new URL(p.url);
      if (u.pathname !== "/") u.pathname = u.pathname.replace(/\/+$/, "");
      return u.toString();
    }),
  },
  {
    id: "url-param-advice", version: 1, severity: "low", confidence: 0.85, title: "Indexable URLs with session, sort, filter, print or search parameters",
    recommendation: "Canonicalise these variants to the clean URL, or noindex them if they add no unique content.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p)).flatMap((p) => {
      const classes = [...new Set([...new URL(p.url).searchParams.keys()].map(classifyParam).filter((c): c is ParamClass => c !== null))];
      return classes.length ? [{ url: p.url, detail: { classes } }] : [];
    }),
  },
  {
    id: "ai-bot-meta-noindex", version: 1, severity: "low", confidence: 1, title: "Pages with a per-AI-bot noindex meta tag",
    recommendation: "Remove the bot-specific noindex if the page should be visible to that AI crawler.",
    check: (ctx) => [...ctx.pages.values()].flatMap((p) => {
      const bots = Object.entries(p.botMetaRobots ?? {}).filter(([, v]) => v.includes("noindex")).map(([k]) => k);
      return bots.length ? [{ url: p.url, detail: { bots } }] : [];
    }),
  },
  {
    id: "robots-txt-error", version: 1, severity: "high", confidence: 1, title: "robots.txt returns an error (4xx or 5xx)",
    recommendation: "Serve /robots.txt with HTTP 200 (an empty file is fine). Crawlers treat a server error as blocking.",
    check: (ctx) => {
      const start = startPage(ctx);
      if (!start || ctx.robotsStatus == null || ctx.robotsStatus < 400) return [];
      return [{ url: new URL("/robots.txt", start.url).toString(), detail: { status: ctx.robotsStatus } }];
    },
  },
  {
    id: "image-alt-missing", version: 1, severity: "low", confidence: 1, title: "Indexable pages with images missing alt text",
    recommendation: "Add descriptive alt text to content images; use alt=\"\" for decorative ones.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.imagesMissingAlt > 0)
      .map((p) => ({ url: p.url, detail: { missing: p.signals.imagesMissingAlt, images: p.signals.images } })),
  },
  {
    id: "https-mixed-content", version: 1, severity: "high", confidence: 1, title: "HTTPS pages loading http:// resources",
    recommendation: "Load every script, style, image and frame over https://.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.signals.insecureResources.length > 0)
      .map((p) => ({ url: p.url, detail: { resources: p.signals.insecureResources } })),
  },
  {
    id: "dom-nodes-high", version: 1, severity: "low", confidence: 0.9, title: "Pages with more than 1,500 DOM nodes",
    recommendation: "Reduce DOM size (paginate long lists, lazy-render below-the-fold blocks). Size is a measurement, not a ranking claim.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.signals.domNodes > 1500)
      .map((p) => ({ url: p.url, detail: { domNodes: p.signals.domNodes } })),
  },
  {
    id: "schema-article-missing", version: 1, severity: "medium", confidence: 0.9, title: "Blog or news pages without Article-type structured data",
    recommendation: "Add Article or BlogPosting JSON-LD (machine readability; no rich-result promise).",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && /^\/(blog|news)\//.test(new URL(p.url).pathname) && !isArticle(p))
      .map((p) => ({ url: p.url })),
  },
  {
    id: "schema-organization-missing", version: 1, severity: "medium", confidence: 0.9, title: "Start page without Organization or LocalBusiness structured data",
    recommendation: "Add Organization (or LocalBusiness) JSON-LD on the home page with sameAs links.",
    check: (ctx) => {
      const start = startPage(ctx);
      return start && indexableHtml(start) && !start.schemaBlocks.some((b) => b.types.some((t) => /^(Organization|LocalBusiness|Corporation)$/.test(t)))
        ? [{ url: start.url }] : [];
    },
  },
  {
    id: "eeat-author-missing", version: 1, severity: "low", confidence: 0.85, title: "Article pages without a visible author signal",
    recommendation: "Show the author on article pages (byline with a link to an author page) and mark it up.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isArticle(p) && !p.signals.authorSignal).map((p) => ({ url: p.url })),
  },
  {
    id: "eeat-policy-pages-missing", version: 1, severity: "low", confidence: 0.8, title: "No About, Contact or Privacy link found on the site",
    recommendation: "Link About, Contact and Privacy pages from the site (presence only; states who, what and where).",
    check: (ctx) => {
      const start = startPage(ctx);
      if (!start) return [];
      const pages = [...ctx.pages.values()];
      const missing = (["about", "contact", "privacy"] as const).filter((k) => !pages.some((p) => p.signals.policyLinks[k]));
      return missing.length ? [{ url: start.url, detail: { missing } }] : [];
    },
  },
  {
    id: "visible-date-missing", version: 1, severity: "low", confidence: 0.85, title: "Article pages without a machine-readable visible date",
    recommendation: "Show the publish or update date in a <time datetime> element and keep it equal to dateModified.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isArticle(p) && !p.signals.timeDatetime).map((p) => ({ url: p.url })),
  },
  {
    id: "amp-canonical-mismatch", version: 1, severity: "medium", confidence: 0.9, title: "AMP pages whose canonical does not point back to the non-AMP page",
    recommendation: "On the AMP page, canonical must point to the non-AMP URL; the non-AMP page must reference the AMP URL with amphtml.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.signals.amphtml).flatMap((p) => {
      const amp = ctx.pages.get(p.signals.amphtml!);
      if (!amp || !htmlOk(amp)) return [];
      return amp.canonical !== p.finalUrl ? [{ url: amp.url, detail: { canonical: amp.canonical, expected: p.finalUrl } }] : [];
    }),
  },
];

export const EXTRA_RULES: Rule[] = [
  {
    id: "sitemap-url-blocked-by-robots", version: 1, severity: "high", confidence: 1, title: "Sitemap URLs disallowed by robots.txt",
    recommendation: "Remove blocked URLs from the sitemap or allow them in robots.txt. Sitemap and robots.txt must agree.",
    check: (ctx) => {
      const blocked = new Set(ctx.robotsBlocked ?? []);
      return [...ctx.sitemapUrls].filter((u) => blocked.has(u)).map((url) => ({ url }));
    },
  },
  {
    id: "canonical-multiple", version: 1, severity: "high", confidence: 1, title: "Pages with more than one canonical tag",
    recommendation: "Keep exactly one rel=canonical per page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.signals.canonicalCount > 1)
      .map((p) => ({ url: p.url, detail: { canonicals: p.signals.canonicalCount } })),
  },
  {
    id: "html-size-high", version: 1, severity: "low", confidence: 1, title: "HTML documents larger than 1.5 MB",
    recommendation: "Trim inline data and markup. Size is a measurement, not a ranking claim.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.bytes > 1.5 * 1024 * 1024)
      .map((p) => ({ url: p.url, detail: { bytes: p.bytes } })),
  },
  {
    id: "product-schema-incomplete", version: 1, severity: "medium", confidence: 0.9, title: "Product structured data missing offer, rating, brand or identifier",
    recommendation: "Add Offer (price, priceCurrency, availability), brand, and GTIN or SKU. Machine readability only; no rich-result promise.",
    check: (ctx) => [...ctx.pages.values()].flatMap((p) => {
      const prod = p.schemaBlocks.find((b) => b.product)?.product;
      if (!prod) return [];
      const missing = (["offerComplete", "brand", "identifier", "aggregateRating"] as const).filter((k) => !prod[k]);
      return missing.length ? [{ url: p.url, detail: { missing } }] : [];
    }),
  },
  {
    id: "broken-external-link", version: 1, severity: "medium", confidence: 0.85, title: "Links to external pages that return 4xx or 5xx",
    recommendation: "Replace or remove external links that return an error. Re-check after editing.",
    check: (ctx) => {
      const hits: RuleHit[] = [];
      for (const p of ctx.pages.values()) for (const l of p.outlinks) {
        const s = ctx.externalStatus?.get(l);
        if (!ctx.pages.has(l) && s != null && s >= 400) hits.push({ url: p.url, detail: { link: l, status: s } });
      }
      return hits;
    },
  },
  {
    id: "soft-404-suspect", version: 1, severity: "medium", confidence: 0.7, title: "200 pages that look like error pages (soft 404)",
    recommendation: "Return HTTP 404 or 410 for missing content instead of a 200 'not found' page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && /not found|page (does not|doesn't) exist|404/i.test(`${p.title ?? ""} ${p.h1.join(" ")}`))
      .map((p) => ({ url: p.url, detail: { title: p.title } })),
  },
  {
    id: "faq-howto-rich-result-outdated", version: 1, severity: "low", confidence: 1, title: "FAQ or HowTo markup: rich-result advice is outdated",
    recommendation: "Keep the markup only for machine readability. Do not expect FAQ or HowTo rich results; they are not promised.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => p.schemaBlocks.some((b) => b.types.some((t) => t === "FAQPage" || t === "HowTo")))
      .map((p) => ({ url: p.url })),
  },
  {
    id: "breadcrumb-missing", version: 1, severity: "low", confidence: 0.85, title: "Deep indexable pages without BreadcrumbList markup",
    recommendation: "Add visible breadcrumbs and BreadcrumbList JSON-LD on pages 2+ clicks deep.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.depth >= 2 && !p.schemaBlocks.some((b) => b.types.includes("BreadcrumbList")))
      .map((p) => ({ url: p.url, detail: { depth: p.depth } })),
  },
  {
    id: "extract-question-headings-missing", version: 1, severity: "low", confidence: 0.7, title: "Article pages without question-style headings",
    recommendation: "Use question headings (H2/H3 ending in ?) with a direct answer in the first ~60 words under each.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isArticle(p) && p.signals.questionHeadings === 0)
      .map((p) => ({ url: p.url })),
  },
  {
    id: "security-headers-missing", version: 1, severity: "low", confidence: 1, title: "Start page missing security response headers (info)",
    recommendation: "Send Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options and X-Frame-Options (or frame-ancestors).",
    check: (ctx) => {
      const start = startPage(ctx);
      if (!start || !htmlOk(start)) return [];
      const missing = (["hsts", "csp", "xContentTypeOptions", "xFrameOptions"] as const).filter((k) => !start.securityHeaders?.[k]);
      return missing.length ? [{ url: start.url, detail: { missing } }] : [];
    },
  },
  {
    id: "main-text-missing", version: 1, severity: "medium", confidence: 0.7, title: "Indexable pages with very little text in the raw HTML",
    recommendation: "Put the main content in the server-rendered HTML, not only after JavaScript runs. The 150-word threshold is a heuristic.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.wordCount < 150)
      .map((p) => ({ url: p.url, detail: { words: p.signals.wordCount } })),
  },
  {
    id: "near-duplicate-content", version: 1, severity: "medium", confidence: 0.75, title: "Near-duplicate pages (simhash distance 3 or less)",
    recommendation: "Differentiate the pages, or consolidate them with a canonical. Pairwise check; O(n²) on large sites.",
    check: (ctx) => {
      const pool = [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.simhash && p.signals.wordCount >= 50);
      const hits: RuleHit[] = [];
      for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
        const a = pool[i]!, b = pool[j]!;
        let x = BigInt("0x" + a.signals.simhash!) ^ BigInt("0x" + b.signals.simhash!), d = 0;
        while (x) { d += Number(x & 1n); x >>= 1n; }
        if (d <= 3) {
          hits.push({ url: a.url, detail: { near: b.url, distance: d } }, { url: b.url, detail: { near: a.url, distance: d } });
        }
      }
      return hits;
    },
  },
  {
    id: "hreflang-x-default-missing", version: 1, severity: "low", confidence: 0.9, title: "Hreflang sets without an x-default",
    recommendation: "Add hreflang=\"x-default\" pointing at the language-neutral or default-language page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => htmlOk(p) && p.hreflang.length > 0 && !p.hreflang.some((h) => h.lang === "x-default"))
      .map((p) => ({ url: p.url })),
  },
  {
    id: "url-host-variant-duplicate", version: 1, severity: "medium", confidence: 0.9, title: "URLs that differ only by www, scheme or trailing slash",
    recommendation: "Choose one host and scheme (https, with or without www) and 301 the others to it.",
    check: (ctx) => groupDistinct([...ctx.pages.values()].filter(htmlOk), (p) => {
      const u = new URL(p.url);
      return u.host.replace(/^www\./, "") + u.pathname.replace(/(.)\/+$/, "$1") + u.search;
    }),
  },
  {
    id: "answer-too-long", version: 1, severity: "low", confidence: 0.7, title: "Question headings whose first answer is over 60 words",
    recommendation: "Give a direct answer in the first ~60 words under each question heading.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.questionAnswerWords.some((n) => n > 60))
      .map((p) => ({ url: p.url, detail: { longest: Math.max(...p.signals.questionAnswerWords) } })),
  },
  {
    id: "visible-date-mismatch", version: 1, severity: "medium", confidence: 0.9, title: "Visible date differs from dateModified",
    recommendation: "Keep the <time datetime> date equal to the JSON-LD dateModified (same calendar day).",
    check: (ctx) => [...ctx.pages.values()].flatMap((p) => {
      const dm = p.schemaBlocks.find((b) => b.dateModified)?.dateModified;
      const shown = p.signals.timeDatetime;
      if (!indexableHtml(p) || !dm || !shown) return [];
      return dm.slice(0, 10) !== shown.slice(0, 10) ? [{ url: p.url, detail: { dateModified: dm, visible: shown } }] : [];
    }),
  },
  {
    id: "comparison-table-as-image", version: 1, severity: "low", confidence: 0.7, title: "Comparison tables delivered as images",
    recommendation: "Publish comparison tables as HTML <table> so text is extractable.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.tableImages > 0)
      .map((p) => ({ url: p.url, detail: { images: p.signals.tableImages } })),
  },
  {
    id: "http-not-redirected-to-https", version: 1, severity: "high", confidence: 0.9, title: "Plain http:// does not redirect to https://",
    recommendation: "Redirect http:// to https:// with a 301 on every path.",
    check: (ctx) => {
      const start = startPage(ctx);
      return start && ctx.probes?.httpRedirectsToHttps === false ? [{ url: start.url }] : [];
    },
  },
  {
    id: "ssl-expiry-soon", version: 1, severity: "medium", confidence: 1, title: "TLS certificate expires within 30 days",
    recommendation: "Renew the certificate now and confirm automatic renewal works.",
    check: (ctx) => {
      const start = startPage(ctx);
      const days = ctx.probes?.tlsDaysLeft;
      return start && days != null && days < 30 ? [{ url: start.url, detail: { daysLeft: days } }] : [];
    },
  },
  {
    id: "image-sitemap-missing", version: 1, severity: "low", confidence: 0.7, title: "Image-heavy site without image entries in the sitemap",
    recommendation: "Add image:image entries (or an image sitemap) so important images are discoverable. Heuristic: 10 or more images crawled and none listed.",
    check: (ctx) => {
      const start = startPage(ctx);
      const count = ctx.probes?.sitemapImageCount;
      if (!start || count == null || count > 0 || ctx.sitemapUrls.size === 0) return [];
      const images = [...ctx.pages.values()].reduce((n, p) => n + (indexableHtml(p) ? p.signals.images : 0), 0);
      return images >= 10 ? [{ url: start.url, detail: { images } }] : [];
    },
  },
  {
    id: "temporary-redirect-persistent", version: 1, severity: "medium", confidence: 0.9, title: "302/307 redirects that stayed in place for 3 or more crawls",
    recommendation: "A redirect that lasts is permanent in practice: switch it to 301 (or 308) so signals consolidate on the target.",
    check: (ctx) => [...ctx.pages.values()].flatMap((p) => {
      const runs = ctx.probes?.tempRedirectRuns?.get(p.url) ?? 0;
      return runs >= 3 && p.redirectStatuses.some((s) => s === 302 || s === 307) ? [{ url: p.url, detail: { crawls: runs, target: p.finalUrl } }] : [];
    }),
  },
  {
    id: "summary-block-missing", version: 1, severity: "low", confidence: 0.6, title: "Article pages without a summary or key-takeaways block",
    recommendation: "Add a short summary or key-takeaways block near the top. Heuristic: looks for summary, takeaway, tldr or key-points markup.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isArticle(p) && !p.signals.summaryBlock).map((p) => ({ url: p.url })),
  },
  {
    id: "sxo-cta-missing", version: 1, severity: "medium", confidence: 0.7, title: "Commercial pages without a visible conversion call to action",
    recommendation: "Show one clear conversion action (book, buy, quote, contact) above the fold. Presence check only; wording is a heuristic.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isCommercial(p) && p.signals.ctaCount === 0).map((p) => ({ url: p.url })),
  },
  {
    id: "sxo-contact-route-missing", version: 1, severity: "low", confidence: 0.7, title: "Commercial pages with no form and no contact route",
    recommendation: "Give commercial pages a contact route: a form, or a link to a contact or pricing page.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && isCommercial(p) && p.signals.formCount === 0 && !p.signals.policyLinks.contact)
      .map((p) => ({ url: p.url })),
  },
  {
    id: "rss-feed-missing", version: 1, severity: "low", confidence: 0.8, title: "No RSS or Atom feed linked from the start page",
    recommendation: "Publish and link an RSS or Atom feed for content sites (presence only).",
    check: (ctx) => {
      const start = startPage(ctx);
      return start && indexableHtml(start) && !start.signals.rssFeed ? [{ url: start.url }] : [];
    },
  },
];

function startPage(ctx: AuditContext): PageRecord | undefined {
  return [...ctx.pages.values()].find((p) => p.depth === 0);
}
/** Commercial intent by path or schema (SXO checks run only here). */
const isCommercial = (p: PageRecord) => /^\/(services?|products?|pricing|shop|buy|book|plans?)(\/|$)/.test(new URL(p.url).pathname)
  || p.schemaBlocks.some((b) => b.types.some((t) => t === "Product" || t === "Offer"));
const isArticle = (p: PageRecord) => p.schemaBlocks.some((b) => b.types.some((t) => /^(Article|BlogPosting|NewsArticle)$/.test(t)));

export type ParamClass = "session" | "sort" | "filter" | "print" | "search" | "tag";
/** Parameter classes that usually create duplicate or thin URLs. Pagination is deliberately not flagged. */
export function classifyParam(key: string): ParamClass | null {
  const k = key.toLowerCase();
  if (/^(sid|session|phpsessid|jsessionid)$/.test(k)) return "session";
  if (/^(sort|order|orderby)$/.test(k)) return "sort";
  if (/^(filter|color|size|price|brand)$/.test(k)) return "filter";
  if (/^(print|printable)$/.test(k)) return "print";
  if (/^(q|s|search|query|keyword)$/.test(k)) return "search";
  if (k === "tag") return "tag";
  return null;
}

function groupDistinct(pages: PageRecord[], key: (p: PageRecord) => string): RuleHit[] {
  const groups = new Map<string, string[]>();
  for (const p of pages) groups.set(key(p), [...(groups.get(key(p)) ?? []), p.url]);
  return [...groups.values()].map((u) => [...new Set(u)]).filter((u) => u.length > 1)
    .flatMap((urls) => urls.map((url) => ({ url, detail: { variants: urls.filter((x) => x !== url) } })));
}

// ---- plan §2Q: over-optimisation and agent readiness. Signals that are null (page crawled before they existed) are skipped, never treated as 0.
const tmpl = (url: string) => { const segs = new URL(url).pathname.split("/").filter(Boolean); return segs.length === 0 ? "/" : "/" + [segs[0], ...segs.slice(1).map(() => "*")].join("/"); };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const groupsOf = (pages: PageRecord[]) => { const g = new Map<string, PageRecord[]>(); for (const p of pages) g.set(tmpl(p.url), [...(g.get(tmpl(p.url)) ?? []), p]); return g; };

const S7_RULES: Rule[] = [
  {
    id: "variant-url-indexable-duplicate", version: 1, severity: "medium", confidence: 0.6, title: "Product variant URLs (colour, size, variant) that are indexable and do not point to the main product page",
    recommendation: "Set the canonical of variant URLs to the main product URL, or noindex them, so one product is not split across many URLs. Looks for variant, colour, size or SKU parameters.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && /[?&](variant|color|colour|size|sku|attribute_[a-z_]+)=/i.test(p.url)
      && (!p.canonical || p.canonical === p.url)).map((p) => ({ url: p.url })),
  },
  {
    id: "thin-collection-page", version: 1, severity: "low", confidence: 0.55, title: "Collection or category pages that list few products and have little text",
    recommendation: "Add products and a short helpful introduction, or merge the page into a stronger collection. Flags /collections, /category and /shop pages with under 4 product links and under 150 words.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && /^\/(collections?|category|categories|shop)\/[^/]+\/?$/.test(new URL(p.url).pathname) && !p.url.includes("?")
      && p.outlinks.filter((o) => /\/products?\//.test(o)).length < 4 && p.signals.wordCount < 150).map((p) => ({ url: p.url, detail: { productLinks: p.outlinks.filter((o) => /\/products?\//.test(o)).length, words: p.signals.wordCount } })),
  },
  {
    id: "keyword-stuffing-suspected", version: 1, severity: "medium", confidence: 0.5, title: "Pages where one word makes up an unusually large share of the text",
    recommendation: "Reword the page so it reads naturally. This compares each page with other pages on the same template, needs at least 150 content words and 4 pages in the template, and is a heuristic: there is no keyword-density target to hit.",
    check: (ctx) => {
      const hits: RuleHit[] = [];
      for (const peers of groupsOf([...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.topTermShare != null)).values()) {
        if (peers.length < 4) continue;
        const med = median(peers.map((p) => p.signals.topTermShare!));
        for (const p of peers) if (p.signals.topTermShare! >= 0.06 && p.signals.topTermShare! >= med * 2.5) hits.push({ url: p.url, detail: { term: p.signals.topTerm, share: Math.round(p.signals.topTermShare! * 1000) / 10, templateMedian: Math.round(med * 1000) / 10 } });
      }
      return hits;
    },
  },
  {
    id: "thin-page-vs-template", version: 1, severity: "medium", confidence: 0.55, title: "Indexable pages with far less text than other pages on the same template",
    recommendation: "Add the useful detail the page is missing, or merge or noindex it if it has no purpose of its own. Compares main-text words with the template median (at least 4 pages, median 300+ words, page under 40% of it).",
    check: (ctx) => {
      const hits: RuleHit[] = [];
      for (const peers of groupsOf([...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.boilerplateWords != null)).values()) {
        if (peers.length < 4) continue;
        const main = (p: PageRecord) => Math.max(0, p.signals.wordCount - (p.signals.boilerplateWords ?? 0));
        const med = median(peers.map(main));
        if (med < 300) continue;
        for (const p of peers) if (main(p) < med * 0.4) hits.push({ url: p.url, detail: { mainWords: main(p), templateMedian: Math.round(med) } });
      }
      return hits;
    },
  },
  {
    id: "boilerplate-heavy-page", version: 1, severity: "low", confidence: 0.55, title: "Pages that are mostly navigation and footer text",
    recommendation: "Give the page its own substantial content. Flags pages where menu, header, footer and sidebar words are over 85% of the text and the page has under 200 words of its own.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.boilerplateWords != null && p.signals.wordCount >= 60
      && p.signals.boilerplateWords / p.signals.wordCount > 0.85 && p.signals.wordCount - p.signals.boilerplateWords < 200)
      .map((p) => ({ url: p.url, detail: { boilerplateWords: p.signals.boilerplateWords, ownWords: p.signals.wordCount - p.signals.boilerplateWords! } })),
  },
  {
    id: "agent-key-actions-need-js", version: 1, severity: "low", confidence: 0.5, title: "Information only: no contact, pricing, booking or product link in the raw HTML of near-empty pages",
    recommendation: "AI agents and simple crawlers do not run JavaScript. Make sure the way to contact you, see prices, book or buy is a real link in the server-rendered HTML. Flags only pages that are shells (under 150 words) and show none of these links.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.depth <= 1 && p.signals.keyActionLinks != null && p.signals.wordCount < 150
      && !Object.values(p.signals.keyActionLinks).some(Boolean)).map((p) => ({ url: p.url })),
  },
  {
    id: "agent-form-fields-unlabelled", version: 1, severity: "low", confidence: 0.8, title: "Information only: form fields without a label",
    recommendation: "Give every form field a visible label, aria-label or title. Unlabelled fields are hard for screen readers and AI agents to fill in correctly.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && (p.signals.unlabelledFields ?? 0) > 0)
      .map((p) => ({ url: p.url, detail: { fields: p.signals.unlabelledFields } })),
  },
  {
    id: "agent-price-not-machine-readable", version: 1, severity: "low", confidence: 0.55, title: "Information only: a price is shown but there is no Product markup with a complete offer",
    recommendation: "Add Product structured data with price, currency and availability so assistants and shopping agents can read the price reliably. Looks for a currency amount in the text on product-style pages.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => indexableHtml(p) && p.signals.priceText === true && isCommercial(p)
      && !(p.schemaBlocks ?? []).some((b) => b.valid && b.product?.offerComplete)).map((p) => ({ url: p.url })),
  },
];


/** plan 2T: Arabic-first checks. Pages crawled before the signals existed (arabic undefined) are skipped, never counted. */
const arabicPage = (p: PageRecord) => indexableHtml(p) && !!p.signals.arabic && p.signals.arabic.arabicWords >= 20 && p.signals.arabic.arabicShare >= 0.5;
const ARABIC_RULES: Rule[] = [
  {
    id: "arabic-dir-not-rtl", version: 1, severity: "medium", confidence: 0.9, title: "Arabic pages are not set to right-to-left",
    recommendation: "Add dir=\"rtl\" to the <html> element (or the page wrapper) so punctuation, lists, tables and forms flow from the right. Without it Arabic text can look broken next to numbers, brackets and Latin words.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => arabicPage(p) && p.signals.arabic!.htmlDir !== "rtl" && p.signals.arabic!.bodyDir !== "rtl").map((p) => ({ url: p.url, detail: { dir: p.signals.arabic!.htmlDir } })),
  },
  {
    id: "arabic-lang-missing", version: 1, severity: "medium", confidence: 0.9, title: "Arabic pages do not declare an Arabic language",
    recommendation: "Set lang=\"ar\" (or a regional code such as ar-AE) on the <html> element. Search engines, screen readers and translation tools use it to pick the right voice, hyphenation and result language.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => arabicPage(p) && !(p.signals.arabic!.htmlLang ?? "").startsWith("ar")).map((p) => ({ url: p.url, detail: { lang: p.signals.arabic!.htmlLang } })),
  },
  {
    id: "arabic-mixed-numerals", version: 1, severity: "low", confidence: 0.6, title: "Information only: Arabic-Indic and Western digits are mixed on a page",
    recommendation: "Pick one numeral style per page (٠١٢٣ or 0123) and use it everywhere, including prices, dates and phone numbers. Mixed styles confuse readers, copy and paste, and search matching.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => arabicPage(p) && p.signals.arabic!.indicDigits >= 3 && p.signals.arabic!.westernDigits >= 3).map((p) => ({ url: p.url, detail: { indic: p.signals.arabic!.indicDigits, western: p.signals.arabic!.westernDigits } })),
  },
  {
    id: "arabic-font-not-declared", version: 1, severity: "low", confidence: 0.5, title: "Information only: no web font that covers Arabic is loaded",
    recommendation: "Load an Arabic-capable web font (for example Cairo, Tajawal, IBM Plex Sans Arabic or Noto Naskh Arabic) with font-display: swap. Without one, Arabic text uses whatever the visitor's device has, which can look uneven. DDSEO only sees fonts declared in the page HTML and inline CSS.",
    check: (ctx) => [...ctx.pages.values()].filter((p) => arabicPage(p) && !p.signals.arabic!.fontDeclared).map((p) => ({ url: p.url })),
  },
];

export const RULES: Rule[] = [...BASE_RULES, ...EXTRA_RULES, ...S7_RULES, ...ARABIC_RULES];
