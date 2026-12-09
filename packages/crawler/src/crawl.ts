import robotsParser from "robots-parser";
import { guardedFetch, type FetchOptions } from "./fetch.js";
import { parseHtml, parseSitemap, normaliseUrl, emptySignals } from "./parse.js";
import type { PageRecord } from "./types.js";

export interface CrawlCheckpoint { queue: { url: string; depth: number }[]; seen: string[]; pagesDone: number }

export interface CrawlOptions extends FetchOptions {
  startUrl: string;
  maxPages?: number;          // hard cap
  maxDepth?: number;
  concurrency?: number;
  perHostIntervalMs?: number; // politeness: min gap between requests to the host
  respectRobots?: boolean;
  useSitemap?: boolean;
  checkpointEvery?: number;
  resumeFrom?: CrawlCheckpoint;
  onPage: (page: PageRecord) => Promise<void> | void;
  /** Raw HTML of each fetched HTML page (for evidence storage). Called before onPage. */
  onBody?: (page: PageRecord, html: string) => Promise<void> | void;
  onCheckpoint?: (cp: CrawlCheckpoint) => Promise<void> | void;
  shouldStop?: () => boolean;
}

export interface CrawlSummary {
  pagesCrawled: number; sitemapUrls: string[]; robotsBlocked: string[]; stoppedEarly: boolean;
  /** HTTP status of /robots.txt; null when the fetch failed or robots was not requested (missing data, not 0). */
  robotsStatus: number | null;
  robotsTxt: string | null;
  /** Number of image:loc entries found across sitemaps (image sitemap evidence). */
  sitemapImageCount: number;
  /** HTTP status of /llms.txt; null = not fetched or failed. Presence is informational only. */
  llmsTxtStatus: number | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function scopeHosts(startUrl: string): Set<string> {
  const h = new URL(startUrl).host.toLowerCase();
  return new Set([h, h.startsWith("www.") ? h.slice(4) : `www.${h}`]);
}

export async function crawl(o: CrawlOptions): Promise<CrawlSummary> {
  const maxPages = o.maxPages ?? 500, maxDepth = o.maxDepth ?? 5, concurrency = Math.max(1, o.concurrency ?? 2);
  const interval = o.perHostIntervalMs ?? 1000, every = o.checkpointEvery ?? 50;
  const hosts = scopeHosts(o.startUrl);
  const origin = new URL(o.startUrl).origin;
  const inScope = (u: string) => { try { return hosts.has(new URL(u).host.toLowerCase()); } catch { return false; } };
  const fopts: FetchOptions = { guard: o.guard, timeoutMs: o.timeoutMs, maxBytes: o.maxBytes, maxRedirects: o.maxRedirects, userAgent: o.userAgent };
  const ua = o.userAgent ?? "DDSEOBot";

  // robots.txt
  let robots: ReturnType<typeof robotsParser> | null = null;
  const sitemapRefs: string[] = [];
  let robotsStatus: number | null = null;
  let robotsTxt: string | null = null;
  if (o.respectRobots !== false) {
    const r = await guardedFetch(`${origin}/robots.txt`, fopts);
    if (r.ok) robotsStatus = r.status;
    if (r.ok && r.status === 200 && r.body) {
      robotsTxt = r.body;
      robots = robotsParser(`${origin}/robots.txt`, r.body);
      sitemapRefs.push(...robots.getSitemaps());
    }
  }
  // llms.txt: presence is recorded as evidence only (no ranking claim)
  const llms = await guardedFetch(`${origin}/llms.txt`, fopts);
  const llmsTxtStatus: number | null = llms.ok ? llms.status : null;
  const allowed = (u: string) => !robots || robots.isAllowed(u, ua) !== false;

  // sitemaps (inventory for orphan / sitemap-consistency checks)
  const sitemapUrls = new Set<string>();
  let sitemapImageCount = 0;
  if (o.useSitemap !== false) {
    const todo = sitemapRefs.length ? [...sitemapRefs] : [`${origin}/sitemap.xml`];
    for (let i = 0; i < todo.length && i < 10 && sitemapUrls.size < 50_000; i++) {
      const sm = todo[i]!;
      if (!inScope(sm)) continue;
      const r = await guardedFetch(sm, { ...fopts, maxBytes: 20 * 1024 * 1024 });
      if (!r.ok || r.status !== 200 || !r.body) continue;
      const { urls, sitemaps, imageCount } = parseSitemap(r.body);
      sitemapImageCount += imageCount;
      urls.forEach((u) => { const n = normaliseUrl(u, sm); if (n && inScope(n)) sitemapUrls.add(n); });
      todo.push(...sitemaps);
    }
  }

  const seen = new Set<string>(o.resumeFrom?.seen ?? []);
  const queue: { url: string; depth: number }[] = o.resumeFrom ? [...o.resumeFrom.queue] : [];
  let pagesDone = o.resumeFrom?.pagesDone ?? 0;
  const enqueue = (url: string, depth: number) => {
    if (depth > maxDepth || seen.has(url) || !inScope(url)) return;
    seen.add(url);
    queue.push({ url, depth });
  };
  if (!o.resumeFrom) {
    enqueue(normaliseUrl(o.startUrl, o.startUrl)!, 0);
    for (const u of sitemapUrls) enqueue(u, 1);
  }

  const robotsBlocked: string[] = [];
  let nextSlot = 0, sinceCheckpoint = 0, stoppedEarly = false, inFlight = 0;
  const inFlightItems = new Set<{ url: string; depth: number }>();

  const checkpoint = async () => {
    sinceCheckpoint = 0;
    // in-flight items go back to the front so a resume after worker death re-fetches them
    await o.onCheckpoint?.({ queue: [...inFlightItems, ...queue], seen: [...seen], pagesDone });
  };

  const workerLoop = async () => {
    while (true) {
      if (o.shouldStop?.()) { stoppedEarly = true; return; }
      if (pagesDone + inFlight >= maxPages) return;
      const item = queue.shift();
      if (!item) { if (inFlight === 0) return; await sleep(20); continue; }
      if (!allowed(item.url)) { robotsBlocked.push(item.url); continue; }
      inFlight++;
      inFlightItems.add(item);
      const wait = Math.max(0, nextSlot - Date.now());
      nextSlot = Math.max(nextSlot, Date.now()) + interval;
      if (wait) await sleep(wait);
      const page = await fetchPage(item.url, item.depth);
      await o.onPage(page);
      if (page.fetchStatus === "ok") {
        if (page.finalUrl !== item.url) enqueue(page.finalUrl, item.depth);
        for (const l of page.outlinks) enqueue(l, item.depth + 1);
      }
      inFlightItems.delete(item);
      inFlight--;
      pagesDone++;
      if (++sinceCheckpoint >= every) await checkpoint();
    }
  };

  const fetchPage = async (url: string, depth: number): Promise<PageRecord> => {
    const r = await guardedFetch(url, fopts);
    const base: PageRecord = {
      url, depth, statusCode: r.status, fetchStatus: r.ok ? "ok" : r.blocked ? "refused" : "failed", error: r.error,
      redirectChain: r.redirectChain, redirectStatuses: r.redirectStatuses, finalUrl: r.finalUrl, contentType: r.headers["content-type"] ?? null,
      xRobotsTag: r.headers["x-robots-tag"] ?? null, title: null, metaDescription: null, metaRobots: null, botMetaRobots: {}, signals: emptySignals(), canonical: null,
      securityHeaders: {
        hsts: !!r.headers["strict-transport-security"], csp: !!r.headers["content-security-policy"],
        xContentTypeOptions: !!r.headers["x-content-type-options"], xFrameOptions: !!r.headers["x-frame-options"],
      },
      h1: [], hreflang: [], schemaBlocks: [], outlinks: [], bytes: r.bytes, sha256: r.sha256, fetchedAt: new Date().toISOString(),
    };
    if (r.ok && r.body && (base.contentType ?? "").includes("html")) {
      Object.assign(base, parseHtml(r.body, r.finalUrl));
      await o.onBody?.(base, r.body);
    }
    return base;
  };

  await Promise.all(Array.from({ length: concurrency }, workerLoop));
  await checkpoint();
  return { pagesCrawled: pagesDone, sitemapUrls: [...sitemapUrls], robotsBlocked, stoppedEarly, robotsStatus, robotsTxt, llmsTxtStatus, sitemapImageCount };
}
