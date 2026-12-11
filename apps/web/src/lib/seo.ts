import type { Metadata } from "next";
import { PUBLIC_MODULES } from "./public-content";
import { GUIDES } from "./site-content2";
import { TOOLS, type T2 } from "./site-content";

export const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://ddotsseo.com").replace(/\/$/, "");
export const LOCALES = ["en", "ar"] as const;

/** Every indexable public path (without locale). Used by sitemap.ts and the tests. */
export const PUBLIC_PATHS: string[] = [
  "/welcome", "/demo", "/tools", "/sample-report", "/agencies", "/uae-gcc", "/resources", "/data-sources", "/faq", "/contact", "/changelog", "/status",
  "/pricing", "/api-docs", "/tour", "/methodology", "/compare", "/old-vs-new-seo", "/free-audit", "/free-ai-check", "/request-licence",
  ...PUBLIC_MODULES.map((m) => `/product/${m.slug}`), ...GUIDES.map((g) => `/resources/${g.slug}`), ...TOOLS.map((t) => `/tools/${t.slug}`),
  "/legal/terms", "/legal/privacy", "/legal/refund", "/legal/data-retention",
];

/** Per-page metadata: title, description, canonical and en/ar alternates (hreflang) for the page's own locale. */
export function pageMeta(locale: string, path: string, title: T2, description: T2): Metadata {
  const l = locale === "ar" ? "ar" : "en", url = `${SITE}/${l}${path}`;
  return {
    title: title[l], description: description[l],
    alternates: { canonical: url, languages: { en: `${SITE}/en${path}`, ar: `${SITE}/ar${path}`, "x-default": `${SITE}/en${path}` } },
    openGraph: { title: title[l], description: description[l], url, siteName: "DDSEO", type: "website", locale: l === "ar" ? "ar_AE" : "en_US", alternateLocale: l === "ar" ? "en_US" : "ar_AE" },
    twitter: { card: "summary_large_image", title: title[l], description: description[l] },
  };
}
export const seo = (path: string, title: T2, description: T2) => async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => pageMeta((await params).locale, path, title, description);
