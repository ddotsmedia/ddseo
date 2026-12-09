// Gate 4 — Bounded crawling: private/metadata destinations and hostile payloads are blocked; resource limits hold;
// a representative 10,000-URL run resumes after worker failure without losing or repeating pages.
import { describe, it, expect, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { crawl, guardedFetch, type CrawlCheckpoint } from "@ddseo/crawler";

const servers: Server[] = [];
const serve = (h: Parameters<typeof createServer>[1]) => new Promise<string>((res) => { const s = createServer(h).listen(0, "127.0.0.1", () => { servers.push(s); res(`http://127.0.0.1:${(s.address() as AddressInfo).port}`); }); });
afterAll(() => { servers.forEach((s) => s.closeAllConnections?.()); servers.forEach((s) => s.close()); });
const T = { allowLoopbackForTesting: true };

describe("gate 4: bounded crawling", () => {
  it("private, loopback, link-local, metadata and non-http destinations are refused with no request made", async () => {
    const targets = ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://10.0.0.5/", "http://192.168.1.1/", "http://172.16.0.1/", "http://0.0.0.0/",
      "http://2130706433/", "http://0x7f.0.0.1/", "http://[::ffff:169.254.169.254]/", "http://metadata.google.internal/", "file:///etc/passwd", "gopher://127.0.0.1:70/", "ftp://example.com/", "http://user:pass@127.0.0.1/"];
    for (const u of targets) { const r = await guardedFetch(u, { timeoutMs: 3000 }); expect(r.ok, u).toBe(false); expect(r.body, u).toBeNull(); }
  });

  it("a public page that redirects into the private network or metadata address is stopped at the hop", async () => {
    for (const to of ["http://169.254.169.254/", "http://10.0.0.1/admin", "http://[::1]:9/"]) {
      const base = await serve((_q, r) => { r.writeHead(302, { location: to }); r.end(); });
      const r = await guardedFetch(base + "/", { guard: T, timeoutMs: 3000 });
      expect(r.ok, to).toBe(false);
    }
  });

  it("hostile payloads: endless redirects, oversized and compressed-bomb bodies, slow responses are cut off", async () => {
    const loop = await serve((q, r) => { r.writeHead(302, { location: `/${Math.random()}` }); r.end(); });
    expect((await guardedFetch(loop + "/", { guard: T, maxRedirects: 5, timeoutMs: 5000 })).ok).toBe(false);

    const big = await serve((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); const chunk = Buffer.alloc(65536, 97); let n = 0; const w = () => { while (n++ < 2000) if (!r.write(chunk)) return void r.once("drain", w); r.end(); }; w(); });
    const b = await guardedFetch(big + "/", { guard: T, maxBytes: 1_000_000, timeoutMs: 10_000 });
    expect((b.body?.length ?? 0) <= 1_000_000, "oversized body capped").toBe(true);

    const bomb = gzipSync(Buffer.alloc(200 * 1024 * 1024, 97));          // ~200 MB when inflated, ~200 KB on the wire
    const z = await serve((_q, r) => { r.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); r.end(bomb); });
    const zr = await guardedFetch(z + "/", { guard: T, maxBytes: 1_000_000, timeoutMs: 10_000 });
    expect((zr.body?.length ?? 0) <= 1_000_000, "compressed bomb capped after inflation").toBe(true);

    const slow = await serve((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); const i = setInterval(() => r.write("x"), 200); r.on("close", () => clearInterval(i)); });
    const t0 = Date.now();
    const s = await guardedFetch(slow + "/", { guard: T, timeoutMs: 1500 });
    expect(Date.now() - t0).toBeLessThan(6000); expect(s.ok === false || (s.body?.length ?? 0) < 100).toBe(true);
  });

  it("resource limits hold on a site with unlimited pages: max pages and max depth are enforced", async () => {
    const inf = await serve((q, r) => { const n = Number(/\/p(\d+)/.exec(q.url ?? "")?.[1] ?? 0); r.writeHead(200, { "content-type": "text/html" }); r.end(`<html><head><title>${n}</title></head><body><h1>x</h1>${[1, 2, 3].map((k) => `<a href="/p${n * 3 + k}">n</a>`).join("")}</body></html>`); });
    const seen: string[] = [];
    const s = await crawl({ startUrl: inf + "/", maxPages: 30, maxDepth: 3, guard: T, perHostIntervalMs: 0, concurrency: 4, respectRobots: false, useSitemap: false, onPage: (p) => { seen.push(p.url); } });
    expect(s.pagesCrawled).toBeLessThanOrEqual(30); expect(seen.length).toBeLessThanOrEqual(30);
    const shallow: number[] = [];
    await crawl({ startUrl: inf + "/", maxPages: 500, maxDepth: 2, guard: T, perHostIntervalMs: 0, concurrency: 4, respectRobots: false, useSitemap: false, onPage: (p) => { shallow.push(p.depth); } });
    expect(Math.max(...shallow)).toBeLessThanOrEqual(2);
  });

  it("a representative 10,000-URL run resumes from its checkpoint after the worker dies: all pages covered, none lost, re-fetch bounded", async () => {
    const N = 10_000;
    const tree = await serve((q, r) => {      // /p/N links to its 10 children 10N+1..10N+10 (depth 4 reaches 11,111)
      const n = Number(/\/p\/(\d+)/.exec(q.url ?? "")?.[1] ?? 0);
      if (/robots|sitemap/.test(q.url ?? "")) { r.writeHead(404); return void r.end(); }
      r.writeHead(200, { "content-type": "text/html" });
      r.end(`<html><head><title>P${n}</title></head><body><h1>P${n}</h1>${Array.from({ length: 10 }, (_, k) => `<a href="/p/${n * 10 + k + 1}">c</a>`).join("")}</body></html>`);
    });
    const opts = { maxPages: N, maxDepth: 6, guard: T, perHostIntervalMs: 0, concurrency: 24, respectRobots: false, useSitemap: false, checkpointEvery: 250 };
    const first = new Set<string>(); let cp: CrawlCheckpoint | undefined; let fetched = 0;
    const a = await crawl({ startUrl: tree + "/p/0", ...opts, onPage: (p) => { fetched++; first.add(p.url); }, onCheckpoint: (c) => { cp = structuredClone(c); }, shouldStop: () => first.size >= 4000 });
    expect(a.stoppedEarly).toBe(true); expect(cp).toBeDefined();
    const savedAtCheckpoint = cp!.pagesDone;
    expect(savedAtCheckpoint).toBeGreaterThan(3000); expect(savedAtCheckpoint).toBeLessThanOrEqual(first.size);
    // the worker restarts with only the persisted state: pages up to the checkpoint plus the checkpoint itself
    const persisted = new Set([...first].slice(0, savedAtCheckpoint));
    const second = new Set<string>(); let refetched = 0;
    const b = await crawl({ startUrl: tree + "/p/0", ...opts, resumeFrom: cp, onPage: (p) => { second.add(p.url); if (persisted.has(p.url)) refetched++; } });
    expect(b.stoppedEarly).toBe(false);
    const all = new Set([...persisted, ...second]);
    expect(all.size).toBe(N);                                           // nothing lost
    expect(refetched).toBeLessThanOrEqual(24 + 5);                      // nothing meaningfully repeated (in-flight pages at most)
    expect(fetched).toBeGreaterThan(3999);
  });
});
