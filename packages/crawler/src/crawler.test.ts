import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { isBlockedIp, checkUrl, guardedLookup, BlockedDestinationError } from "./ssrf.js";
import { guardedFetch } from "./fetch.js";
import { crawl, type CrawlCheckpoint } from "./crawl.js";
import type { PageRecord } from "./types.js";
import { startFixtureSite } from "./testing.js";

const T = { allowLoopbackForTesting: true };

describe("SSRF guard (acceptance gate: bounded crawling)", () => {
  it.each(["10.0.0.1", "172.16.5.4", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
    "255.255.255.255", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "not-an-ip"])("blocks %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });
  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])("allows public %s", (ip) => expect(isBlockedIp(ip)).toBe(false));
  it("test flag allows loopback only, not private or metadata", () => {
    expect(isBlockedIp("127.0.0.1", true)).toBe(false);
    expect(isBlockedIp("169.254.169.254", true)).toBe(true);
    expect(isBlockedIp("10.0.0.1", true)).toBe(true);
  });
  it.each(["file:///etc/passwd", "ftp://example.com/", "gopher://x/", "http://user:pw@example.com/", "http://example.com:8080/",
    "http://localhost/", "http://metadata.google.internal/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "javascript:alert(1)"])("rejects %s", (u) => {
    expect(() => checkUrl(u)).toThrow(BlockedDestinationError);
  });
  it("DNS lookup refuses names that resolve to loopback", async () => {
    const err = await new Promise((r) => guardedLookup()("localhost", {}, (e: unknown) => r(e)));
    expect(err).toBeInstanceOf(BlockedDestinationError);
  });
});

describe("guarded fetch against hostile fixtures", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  beforeAll(async () => { site = await startFixtureSite(); });
  afterAll(() => site.close());

  it("blocks a redirect to the cloud metadata address", async () => {
    const r = await guardedFetch(`${site.origin}/to-metadata`, { guard: T });
    expect(r).toMatchObject({ ok: false, blocked: true });
  });
  it("blocks a redirect into the private network", async () => {
    expect(await guardedFetch(`${site.origin}/to-private`, { guard: T })).toMatchObject({ ok: false, blocked: true });
  });
  it("refuses bodies over the byte cap", async () => {
    const r = await guardedFetch(`${site.origin}/big`, { guard: T, maxBytes: 5 * 1024 * 1024 });
    expect(r.ok).toBe(false); expect(r.error).toMatch(/exceeds/);
  });
  it("times out slow responses", async () => {
    const r = await guardedFetch(`${site.origin}/slow`, { guard: T, timeoutMs: 500 });
    expect(r.ok).toBe(false); expect(r.error).toBe("timeout");
  });
  it("records the full redirect chain", async () => {
    const r = await guardedFetch(`${site.origin}/old`, { guard: T });
    expect(r.status).toBe(200); expect(r.redirectChain).toEqual([`${site.origin}/older`, `${site.origin}/about`]);
  });
});

describe("bounded crawl", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  beforeAll(async () => { site = await startFixtureSite(); });
  afterAll(() => site.close());
  const opts = () => ({ startUrl: `${site.origin}/`, guard: T, perHostIntervalMs: 0, concurrency: 3 });

  it("stays in scope, honours robots.txt and nofollow, reads the sitemap", async () => {
    const pages: PageRecord[] = [];
    const s = await crawl({ ...opts(), onPage: (p) => { pages.push(p); } });
    const urls = new Set(pages.map((p) => p.url.replace(site.origin, "")));
    expect(urls.has("/orphan")).toBe(true);           // discovered via sitemap
    expect(urls.has("/ar")).toBe(true);
    expect(urls.has("/private")).toBe(false);         // robots.txt
    expect(urls.has("/nofollowed")).toBe(false);
    expect([...urls].some((u) => u.includes("example.com"))).toBe(false);
    expect(s.robotsBlocked).toEqual([`${site.origin}/private`]);
    expect(s.sitemapUrls).toContain(`${site.origin}/noindex`);
  });

  it("respects the page cap", async () => {
    const pages: PageRecord[] = [];
    const s = await crawl({ ...opts(), maxPages: 4, onPage: (p) => { pages.push(p); } });
    expect(pages.length).toBe(4); expect(s.pagesCrawled).toBe(4);
  });

  it("resumes from a checkpoint after the worker stops, without losing or repeating pages", async () => {
    const full: string[] = [];
    await crawl({ ...opts(), concurrency: 1, onPage: (p) => { full.push(p.url); } });

    const first: string[] = [];
    let cp: CrawlCheckpoint | undefined;
    await crawl({ ...opts(), concurrency: 1, checkpointEvery: 3, onPage: (p) => { first.push(p.url); },
      onCheckpoint: (c) => { cp = c; }, shouldStop: () => first.length >= 6 });
    expect(cp).toBeDefined();
    const second: string[] = [];
    await crawl({ ...opts(), concurrency: 1, resumeFrom: cp, onPage: (p) => { second.push(p.url); } });
    expect(new Set([...first, ...second])).toEqual(new Set(full));
    expect(first.length + second.length).toBe(full.length);
  });
});
