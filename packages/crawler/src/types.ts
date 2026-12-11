import type { ArabicSignals } from "./arabic.js";
export type FetchStatus = "ok" | "failed" | "refused" | "unavailable";

/** Product completeness flags (presence only). */
export interface ProductInfo { offerComplete: boolean; aggregateRating: boolean; brand: boolean; identifier: boolean }
export interface SchemaBlock { valid: boolean; types: string[]; error?: string; product?: ProductInfo; dateModified?: string }
export interface HreflangLink { lang: string; href: string }

/** Extractable on-page signals (presence/counts only; no scores). */
export interface PageSignals {
  images: number;
  imagesMissingAlt: number;
  insecureResources: string[];      // http:// subresources on an https page
  domNodes: number;
  rssFeed: boolean;
  amphtml: string | null;
  authorSignal: boolean;            // meta author, rel=author, or itemprop=author present
  policyLinks: { about: boolean; contact: boolean; privacy: boolean };
  questionHeadings: number;         // h2/h3 ending in "?"
  tables: number;
  timeDatetime: string | null;      // first <time datetime>
  canonicalCount: number;           // number of rel=canonical links (0 = none, >1 = conflict)
  wordCount: number;                // visible words in raw HTML body (scripts/styles removed)
  simhash: string | null;           // 64-bit simhash of 3-word shingles, hex; null when no text
  questionAnswerWords: number[];    // words in the first paragraph under each question heading (h2/h3 ending ?)
  tableImages: number;              // images whose alt says table/comparison (tables should be HTML)
  summaryBlock: boolean;
  ctaCount: number;                 // visible calls to action: buttons or links with conversion wording
  generator: string | null;         // <meta name="generator"> content (CMS / SEO plugin hint, informational)
  /** plan §2Q signals. null = not measured (page crawled before they existed): rules skip it, never treat it as 0. */
  boilerplateWords: number | null;   // words inside header/nav/footer/aside (outside main/article)
  topTerm: string | null;           // most frequent content word (>=4 letters, stop words removed)
  topTermShare: number | null;      // its share of content words (0..1); null when the page has under 150 content words
  keyActionLinks: { contact: boolean; pricing: boolean; booking: boolean; product: boolean } | null;   // present in the raw HTML (reachable without JavaScript)
  unlabelledFields: number | null;  // visible form inputs with no label, aria-label, title or wrapping label
  priceText: boolean | null;        // a currency amount appears in the visible text
  /** plan 2T: Arabic-first signals. Absent/undefined = page crawled before they existed (rules skip it). */
  arabic?: ArabicSignals | null;
  formCount: number;               // <form> elements (lead capture presence)            // element with class/id summary, takeaway, tldr or key-points
}

export interface PageRecord {
  url: string;
  depth: number;
  statusCode: number | null;
  fetchStatus: FetchStatus;
  error?: string;
  redirectChain: string[];   // hops after the requested url, final url last
  redirectStatuses: number[]; // HTTP status of each hop (301/302/307/308), parallel to redirectChain
  finalUrl: string;
  contentType: string | null;
  xRobotsTag: string | null;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  /** Per-AI-bot meta robots, e.g. <meta name="GPTBot" content="noindex">; keys lowercased. */
  botMetaRobots: Record<string, string>;
  signals: PageSignals;
  /** Presence of response security headers (info only). */
  securityHeaders: { hsts: boolean; csp: boolean; xContentTypeOptions: boolean; xFrameOptions: boolean };
  canonical: string | null;
  h1: string[];
  hreflang: HreflangLink[];
  schemaBlocks: SchemaBlock[];
  outlinks: string[];
  bytes: number;
  sha256: string | null;
  fetchedAt: string;
}
