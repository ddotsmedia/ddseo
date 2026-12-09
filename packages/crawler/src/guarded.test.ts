import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startFixtureSite } from "./testing.js";
import { guardedProbes } from "./site-probes.js";
import { guardedFetch } from "./fetch.js";
import { parseSitemap } from "./parse.js";

describe("guarded site probes and redirect evidence", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  beforeAll(async () => { site = await startFixtureSite(); });
  afterAll(() => site.close());

  it("records the status of every redirect hop", async () => {
    const r = await guardedFetch(`${site.origin}/old`, { guard: { allowLoopbackForTesting: true } });
    expect(r.redirectStatuses).toEqual([301, 301]);
  });

  it("httpProbe does not follow redirects and returns status and location", async () => {
    const p = guardedProbes({ allowLoopbackForTesting: true });
    expect(await p.httpProbe(`${site.origin}/old`)).toEqual({ status: 301, location: "/older" });
  });

  it("headStatus returns the status; unknown (null) for blocked destinations", async () => {
    const p = guardedProbes({ allowLoopbackForTesting: true });
    expect(await p.headStatus(`${site.origin}/missing`)).toBe(404);
    const strict = guardedProbes({});
    expect(await strict.headStatus(`${site.origin}/about`)).toBeNull();           // loopback blocked without the test flag
    expect(await strict.headStatus("http://169.254.169.254/latest/meta-data/")).toBeNull();
  });

  it("tlsValidTo refuses guarded destinations instead of connecting", async () => {
    const p = guardedProbes({});
    expect(await p.tlsValidTo("localhost")).toBeNull();
    expect(await p.tlsValidTo("10.0.0.5")).toBeNull();
  });

  it("parseSitemap counts image:loc entries", () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">` +
      `<url><loc>https://x.com/a</loc><image:image><image:loc>https://x.com/i1.jpg</image:loc></image:image><image:image><image:loc>https://x.com/i2.jpg</image:loc></image:image></url></urlset>`;
    const s = parseSitemap(xml);
    expect(s.urls).toEqual(["https://x.com/a"]);
    expect(s.imageCount).toBe(2);
  });
});
