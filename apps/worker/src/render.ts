import { chromium, type Browser } from "playwright-core";
import dns from "node:dns/promises";
import { guardedFetch, isBlockedIp, parseHtml, checkUrl, type GuardOptions } from "@ddseo/crawler";
import { compareRender, type RenderedView, type Snapshot } from "@ddseo/shared";

/** Measurement script run inside the page. Plain function so it can be serialised into the browser. */
function measure() {
  const vw = window.innerWidth, vh = window.innerHeight, va = vw * vh;
  let overlay = 0;
  document.querySelectorAll("body *").forEach((el) => {
    const cs = getComputedStyle(el);
    if ((cs.position !== "fixed" && cs.position !== "sticky") || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)), h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    overlay = Math.max(overlay, (w * h) / va);
  });
  const abs = (h: string) => { try { const u = new URL(h, location.href); u.hash = ""; return u.href; } catch { return null; } };
  const links = [...new Set([...document.querySelectorAll("a[href]")].map((a) => abs((a as HTMLAnchorElement).getAttribute("href")!)).filter((x): x is string => !!x && /^https?:/.test(x)))];
  const levels = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) => Number(h.tagName[1]));
  const labelled = (el: Element) => !!(el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest("label"));
  return {
    words: (document.body.innerText || "").split(/[^\p{L}\p{N}]+/u).filter(Boolean).length, links,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null, robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? null,
    h1: [...document.querySelectorAll("h1")].map((h) => (h.textContent ?? "").trim()), overlayCoverage: overlay, heightBefore: document.documentElement.scrollHeight,
    paginationLinks: document.querySelectorAll('a[rel~="next"], a[href*="page="], a[href*="/page/"]').length,
    a11y: { htmlLangMissing: !document.documentElement.lang, imagesWithoutAlt: document.querySelectorAll("img:not([alt])").length,
      unlabelledFields: [...document.querySelectorAll("input, select, textarea")].filter((e) => !["hidden", "submit", "button", "image", "reset"].includes((e as HTMLInputElement).type) && !labelled(e)).length,
      headingJumps: levels.filter((l, i) => i > 0 && l - levels[i - 1]! > 1).length },
  };
}

export interface RenderDeps { guard?: GuardOptions; browser?: Browser }

async function allowedRequest(url: string, guard: GuardOptions, cache: Map<string, boolean>): Promise<boolean> {
  if (url.startsWith("data:") || url === "about:blank") return true;
  try {
    const u = checkUrl(url, guard);
    const cached = cache.get(u.hostname);
    if (cached !== undefined) return cached;
    const addrs = await dns.lookup(u.hostname, { all: true });
    const ok = addrs.length > 0 && addrs.every((a) => !isBlockedIp(a.address, !!guard.allowLoopbackForTesting));
    cache.set(u.hostname, ok);
    return ok;
  } catch { return false; }
}

async function view(browser: Browser, url: string, mobile: boolean, guard: GuardOptions): Promise<RenderedView> {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, userAgent: mobile ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 DDSEOBot" : "Mozilla/5.0 DDSEOBot" });
  try {
    const page = await ctx.newPage();
    const cache = new Map<string, boolean>();
    await page.route("**/*", async (r) => ((await allowedRequest(r.request().url(), guard, cache)) ? r.continue() : r.abort()));   // every request, redirects included, passes the SSRF guard
    await page.goto(url, { waitUntil: "networkidle", timeout: 20_000 }).catch(() => {});
    const m = await page.evaluate(measure);
    let after = m.heightBefore;
    for (let i = 0; i < 3; i++) { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(500); after = await page.evaluate(() => document.documentElement.scrollHeight); }
    return { ...m, viewport, heightAfterScroll: after };
  } finally { await ctx.close(); }
}

/** Raw HTML (guarded fetch) versus desktop and mobile renders of the same URL. Render requests are SSRF-checked one by one. */
export async function renderCheck(url: string, deps: RenderDeps = {}) {
  const guard = deps.guard ?? {};
  checkUrl(url, guard);
  const f = await guardedFetch(url, { guard, maxBytes: 3_000_000 });
  if (!f.ok || !f.body) throw new Error(f.blocked ? "blocked destination" : "page could not be fetched");
  const p = parseHtml(f.body, url);
  const raw: Snapshot = { words: p.signals.wordCount, links: p.outlinks, canonical: p.canonical, robots: p.metaRobots, h1: p.h1 };
  const browser = deps.browser ?? (await chromium.launch());
  try { return compareRender(raw, await view(browser, url, false, guard), await view(browser, url, true, guard)); }
  finally { if (!deps.browser) await browser.close(); }
}

import type { TaskHandler } from "./tasks.js";
import { storeTaskObservation } from "./tasks.js";
/** Task handler: renders one URL and stores the comparison as an observation. A failed render stores a valueless failed observation, never zeros. */
export const renderTask = (deps: RenderDeps = {}): TaskHandler => async (ctx) => {
  const url = String(ctx.params.url ?? "");
  try {
    const r = await renderCheck(url, deps);
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "render_check", url, "ok", r));
    return { status: "ok" };
  } catch {
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "render_check", url, "failed", null));
    return { status: "failed" };
  }
};
