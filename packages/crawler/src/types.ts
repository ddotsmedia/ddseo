export type FetchStatus = "ok" | "failed" | "refused" | "unavailable";

export interface SchemaBlock { valid: boolean; types: string[]; error?: string }
export interface HreflangLink { lang: string; href: string }

export interface PageRecord {
  url: string;
  depth: number;
  statusCode: number | null;
  fetchStatus: FetchStatus;
  error?: string;
  redirectChain: string[];   // hops after the requested url, final url last
  finalUrl: string;
  contentType: string | null;
  xRobotsTag: string | null;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  /** Per-AI-bot meta robots, e.g. <meta name="GPTBot" content="noindex">; keys lowercased. */
  botMetaRobots: Record<string, string>;
  canonical: string | null;
  h1: string[];
  hreflang: HreflangLink[];
  schemaBlocks: SchemaBlock[];
  outlinks: string[];
  bytes: number;
  sha256: string | null;
  fetchedAt: string;
}
