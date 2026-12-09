import { scopeHosts } from "./crawl.js";
import type { PageRecord } from "./types.js";

/** Status of each external outlink. null = could not be checked (unknown, never treated as broken). */
export type ExternalStatus = Map<string, number | null>;

/** External outlinks found on the crawled pages (hosts outside the crawl scope). */
export function externalOutlinks(pages: Iterable<PageRecord>, startUrl: string): string[] {
  const hosts = scopeHosts(startUrl);
  const out = new Set<string>();
  for (const p of pages) for (const l of p.outlinks) {
    try { if (!hosts.has(new URL(l).host.toLowerCase())) out.add(l); } catch { /* ignore malformed */ }
  }
  return [...out];
}

/**
 * Checks external links with HEAD (injected fetcher so the caller owns SSRF guards and rate limits).
 * Concurrency is capped; the fetcher returning null means unknown.
 */
export async function checkExternalLinks(
  urls: string[],
  headStatus: (url: string) => Promise<number | null>,
  concurrency = 2,
  intervalMs = 0,
): Promise<ExternalStatus> {
  const result: ExternalStatus = new Map();
  let i = 0;
  const worker = async () => {
    while (i < urls.length) {
      const u = urls[i++]!;
      result.set(u, await headStatus(u).catch(() => null));
      if (intervalMs > 0) await new Promise((r) => setTimeout(r, intervalMs)); // rate limit per worker
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return result;
}
