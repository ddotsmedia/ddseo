import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { renderCheck } from "./render.js";

const PAGES: Record<string, string> = {
  "/plain": `<html lang="en"><head><link rel="canonical" href="/plain"></head><body><h1>Plain</h1><p>${"word ".repeat(80)}</p><a href="/b">b</a></body></html>`,
  "/spa": `<html><body><div id="app"></div><script>document.getElementById("app").innerHTML = "<h1>App</h1><p>" + "dynamic ".repeat(120) + "</p><a href='/js-only'>x</a><img src='data:,'>";</script></body></html>`,
  "/overlay": `<html lang="en"><head><style>#o{position:fixed;inset:0;background:#000;z-index:9}</style></head><body><h1>Offer</h1><p>${"text ".repeat(60)}</p><div id="o">Subscribe now</div></body></html>`,
  "/scroll": `<html lang="en"><body><h1>Feed</h1><div id="f" style="height:1200px">x</div><script>window.addEventListener("scroll",()=>{if(!window.__d){window.__d=1;const d=document.createElement("div");d.style.height="6000px";d.textContent="more";document.body.appendChild(d);}});</script></body></html>`,
};
describe("render check (real Chromium, local fixture server)", () => {
  let srv: http.Server, base = "";
  beforeAll(async () => { srv = http.createServer((q, s) => { const b = PAGES[q.url ?? ""]; s.writeHead(b ? 200 : 404, { "content-type": "text/html" }); s.end(b ?? "nf"); }); await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`; });
  afterAll(async () => { srv.close(); });
  const guard = { allowLoopbackForTesting: true };

  it("a static page has no JavaScript dependence, no overlay and no scroll growth", async () => {
    const r = await renderCheck(base + "/plain", { guard });
    expect(r.content.issue).toBeNull(); expect(r.links.jsOnlyCount).toBe(0); expect(r.interstitial.issue).toBeNull(); expect(r.infiniteScroll.issue).toBeNull(); expect(r.accessibility.htmlLangMissing).toBe(false);
  }, 60_000);
  it("a JavaScript-built page: content and links only exist after rendering; missing lang and alt are reported", async () => {
    const r = await renderCheck(base + "/spa", { guard });
    expect(r.content.rawWords).toBeLessThan(5); expect(r.content.renderedWords).toBeGreaterThan(100); expect(r.content.issue).toMatch(/JavaScript/);
    expect(r.links.jsOnly.some((l) => l.endsWith("/js-only"))).toBe(true);
    expect(r.accessibility).toMatchObject({ htmlLangMissing: true, imagesWithoutAlt: 1 });
    expect(r.h1.differs).toBe(true);
  }, 60_000);
  it("a full-screen overlay on mobile and an infinite scroll without pagination are flagged", async () => {
    expect((await renderCheck(base + "/overlay", { guard })).interstitial.issue).toMatch(/overlay/i);
    const s = await renderCheck(base + "/scroll", { guard });
    expect(s.infiniteScroll.heightGrowth).toBeGreaterThan(1.5); expect(s.infiniteScroll.issue).toMatch(/paginated/);
  }, 90_000);
  it("the SSRF guard still applies: loopback is refused without the testing flag, and unreachable pages fail cleanly", async () => {
    await expect(renderCheck(base + "/plain")).rejects.toThrow();
    await expect(renderCheck("http://127.0.0.1:1/x", { guard })).rejects.toThrow(/could not be fetched/);
  }, 60_000);
});
