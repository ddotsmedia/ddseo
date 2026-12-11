// Post-deploy navigation smoke. Runs on the GitHub runner (or locally) against BASE as the internal "Smoke" user.
// For en and ar, desktop and mobile (hamburger menu): clicks every sidebar link and checks that the page really changed and rendered.
// Exit code 1 on any dead link, console/page error, >=400 on /_next/ or ?_rsc= requests, covered link, or API call slower than 2 s.
// Env: BASE (default https://ddotsseo.com), SMOKE_EMAIL, SMOKE_PASSWORD, SMOKE_FORCE_FAIL=1 (drill: fail on purpose after the real checks).
// Never prints credentials. Needs Chromium (pnpm --filter @ddseo/web exec playwright install --with-deps chromium).
import { createRequire } from "node:module";
const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { chromium } = require("playwright");

const BASE = (process.env.BASE ?? "https://ddotsseo.com").replace(/\/$/, "");
const EMAIL = process.env.SMOKE_EMAIL, PASSWORD = process.env.SMOKE_PASSWORD;
if (!EMAIL || !PASSWORD) { console.error("nav-smoke: SMOKE_EMAIL and SMOKE_PASSWORD are required"); process.exit(2); }
const NAV_TIMEOUT = 10_000, API_MAX_MS = 2_000;
const SMOKE_TOKEN = process.env.SMOKE_TOKEN; // optional: server-side rate-limit bypass (x-smoke-token) when SMOKE_TOKEN is also set in the server env
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [], rows = [];
const fail = (where, msg) => { failures.push(`${where}: ${msg}`); console.log(`FAIL ${where}: ${msg}`); };

// Sign in ONCE (the auth endpoint rate-limits repeated sign-ins from one IP: HTTP 429) and reuse the session cookies for every browser context.
let STATE = null;
async function signedContext(browser, viewport) {
  if (!STATE) {
    const boot = await browser.newContext({ baseURL: BASE });
    let res;
    for (let i = 0; i < 3; i++) {
      res = await boot.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: EMAIL, password: PASSWORD }, headers: { origin: BASE, ...(SMOKE_TOKEN ? { "x-smoke-token": SMOKE_TOKEN } : {}) } });
      if (res.status() !== 429) break;
      await new Promise((r) => setTimeout(r, 11_000));
    }
    if (!res.ok()) throw new Error(`sign-in failed (HTTP ${res.status()})`);
    STATE = await boot.storageState();
    await boot.close();
  }
  const ctx = await browser.newContext({ viewport, baseURL: BASE, storageState: STATE, ...(SMOKE_TOKEN ? { extraHTTPHeaders: { "x-smoke-token": SMOKE_TOKEN } } : {}) });
  // Expert view shows every module tab (Simple, the default for new users, hides them); the first-sign-in tour is dismissed.
  await ctx.addCookies([{ name: "ddseo_mode", value: "expert", url: BASE }]);
  await ctx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
  return ctx;
}

// 1) API timings through the public site (same path the browser uses)
async function apiTimings(browser) {
  const ctx = await signedContext(browser, { width: 1280, height: 900 });
  const timed = async (name, path, headers = {}) => {
    // warm up once (a cold cache right after a container recreate must not fail a deploy), then the best of 3 timings counts against the limit
    await ctx.request.get(`${BASE}${path}`, { headers, timeout: 15_000 }).catch(() => {});
    let r, ms = Infinity;
    for (let i = 0; i < 3; i++) { const t = Date.now(); const x = await ctx.request.get(`${BASE}${path}`, { headers, timeout: 15_000 }); const d = Date.now() - t; if (!r || (x.ok() && (!r.ok() || d < ms))) { r = x; ms = d; } if (x.ok() && d < API_MAX_MS) break; await sleep(500 * (i + 1)); }
    const ok = r.ok() && ms < API_MAX_MS;
    rows.push({ check: `api ${name}`, result: ok ? "ok" : "FAIL", detail: `${r.status()} ${ms} ms` });
    if (!ok) fail(`api ${name}`, `HTTP ${r.status()} in ${ms} ms (limit ${API_MAX_MS} ms)`);
    return r.ok() ? await r.json() : null;
  };
  const orgs = await timed("/api/orgs", "/api/orgs");
  const org = orgs?.[0]?.id;
  if (!org) fail("setup", "the Smoke user has no workspace");
  else {
    const hdr = { "x-org-id": org };
    let projects = await timed("/api/projects", "/api/projects", hdr);
    // Seed through the normal API: a project, and one crawl if it has none (not awaited: the checks below must pass with or without a fresh crawl).
    if (projects && projects.length === 0) {
      const c = await ctx.request.post(`${BASE}/api/projects`, { headers: { ...hdr, origin: BASE }, data: { name: "Smoke", rootUrl: "https://ddotsseo.com/" } });
      rows.push({ check: "seed project", result: c.ok() ? "ok" : "FAIL", detail: String(c.status()) });
      projects = c.ok() ? [await c.json()] : [];
    }
    const proj = projects?.[0]?.id;
    if (proj) {
      for (const p of ["overview", "three-questions", "easy?lang=en", "onboarding-checklist", "actions", "action-suggestions"]) await timed(`overview data /${p.split("?")[0]}`, `/api/projects/${proj}/${p}`, hdr);
      const ov = await ctx.request.get(`${BASE}/api/projects/${proj}/overview`, { headers: hdr }).then((r) => r.ok() ? r.json() : null);
      if (ov && !ov.lastCrawl && !ov.crawlInProgress) {
        const c = await ctx.request.post(`${BASE}/api/projects/${proj}/crawl-runs`, { headers: { ...hdr, origin: BASE }, data: { maxPages: 200, maxDepth: 2 } });
        rows.push({ check: "seed crawl", result: c.ok() ? "ok" : "skipped", detail: `HTTP ${c.status()} (not awaited)` });
      }
    }
  }
  await timed("/api/account/status", "/api/account/status");
  if (org) {
    const plan = await timed("/api/plan", "/api/plan", { "x-org-id": org });
    if (!plan || !["free", "growth", "internal"].includes(plan.tier)) fail("plan", `unexpected /api/plan answer: ${JSON.stringify(plan)}`);
  }
  // What the SERVER sees when it renders pages (a page can look empty while the browser-side API works).
  const d = await timed("server-side view (/dashboard/diag)", "/dashboard/diag");
  const bad = d && ["orgs", "projects", "accountStatus"].filter((k) => d[k]?.ok !== true);
  if (!d || bad.length) fail("server-side view", d ? `server render cannot read: ${bad.join(", ")} (${JSON.stringify(d)})` : "no answer");
  await ctx.close();
}

// 2) clicks
async function walk(browser, locale, mode) {
  const vp = mode === "mobile" ? { width: 390, height: 800 } : { width: 1280, height: 900 };
  const tag = `${locale}/${mode}`;
  const P = locale === "ar" ? "/ar" : "", DASH = `${P}/dashboard`;   // clean URLs: en unprefixed, ar under /ar, the app under /dashboard
  const ctx = await signedContext(browser, vp);
  const page = await ctx.newPage();
  let current = "start";
  const events = [];
  page.on("pageerror", (e) => events.push(`pageerror: ${String(e).slice(0, 160)}`));
  page.on("console", (m) => { if (m.type() === "error") events.push(`console.error: ${m.text().slice(0, 160)}`); });
  page.on("response", (r) => { const u = r.url(); if (r.status() >= 400 && (u.includes("/_next/") || u.includes("?_rsc=") || u.includes("&_rsc="))) events.push(`HTTP ${r.status()} ${u.replace(BASE, "").slice(0, 120)}`); });

  const linkSel = mode === "mobile" ? "header details:first-of-type nav a" : "aside nav a";
  const openMenu = async () => {
    if (mode !== "mobile") return;
    if (!(await page.locator("header details").first().evaluate((d) => d.open))) await page.locator("header details > summary").first().click();
  };
  await page.goto(DASH, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.locator("main").first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {}); // let React hydrate before touching the menu
  await openMenu();
  const hrefs = await page.$$eval(linkSel, (as) => as.map((a) => a.getAttribute("href")).filter(Boolean));
  if (hrefs.length < 15) fail(tag, `only ${hrefs.length} sidebar links found (expected the full menu)`);
  events.length = 0;
  let okCount = 0;
  const tabHrefs = new Set(); // module sub-pages shown as tabs (sidebar groups -> tabs, RUN.md 2W)
  for (const href of hrefs) {
    current = `${tag} ${href}`;
    if (!href.startsWith("/")) { rows.push({ check: `${tag} ${href}`, result: "skipped", detail: "external" }); continue; }
    events.length = 0;
    const t0 = Date.now();
    try {
      await openMenu();
      const link = page.locator(`${linkSel}[href="${href}"]`).first();
      await link.scrollIntoViewIfNeeded({ timeout: 5000 });
      const covered = await link.evaluate((a) => { const r = a.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(el === a || a.contains(el)); });
      if (covered) throw new Error("another element covers the link centre");
      await link.click({ timeout: 5000 });
      const hpath = href.split("#")[0];
      const want = hpath === DASH ? new RegExp(`^${DASH}/?$`) : new RegExp(hpath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/?$");
      await page.waitForURL((u) => want.test(u.pathname), { timeout: NAV_TIMEOUT });
      await page.locator("main").first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
      await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
      if (events.length) throw new Error(events.slice(0, 3).join(" | "));
      okCount++;
      for (const h of await page.$$eval('nav[data-testid="module-tabs"] a', (as) => as.map((a) => a.getAttribute("href")).filter(Boolean)).catch(() => [])) tabHrefs.add(h);
      rows.push({ check: `${tag} ${href}`, result: "ok", detail: `${Date.now() - t0} ms` });
    } catch (e) {
      const msg = String(e.message ?? e).split("\n")[0].slice(0, 200);
      rows.push({ check: `${tag} ${href}`, result: "FAIL", detail: msg });
      fail(`${tag} ${href}`, msg);
      // a dead link must not hide the rest: reload the app home and carry on
      await page.goto(DASH, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    }
  }
  // every module tab must load
  if (mode === "desktop") for (const h of tabHrefs) {
    current = `${tag} tab ${h}`; events.length = 0;
    try {
      await page.goto(h, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.locator("main").first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
      await page.locator('nav[data-testid="module-tabs"]').first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
      await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
      if (events.length) throw new Error(events.slice(0, 3).join(" | "));
      rows.push({ check: current, result: "ok", detail: "tab" });
    } catch (e) { const msg = String(e.message ?? e).split("\n")[0].slice(0, 200); rows.push({ check: current, result: "FAIL", detail: msg }); fail(current, msg); }
  }
  // Easy mode controls: Simple/Expert toggle and the Ctrl+K command palette
  if (mode === "desktop") {
    current = `${tag} easy controls`;
    try {
      await page.goto(DASH, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.locator('[data-testid="mode-toggle"]').first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
      await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
      await page.keyboard.press("Control+k");
      await page.locator('[data-testid="palette"]').waitFor({ state: "visible", timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="palette"]').waitFor({ state: "hidden", timeout: 5000 });
      rows.push({ check: `${tag} easy controls`, result: "ok", detail: "mode toggle + palette" });
      // palette navigates: type a sidebar page's exact label, choose the result whose text equals it, land on that page.
      // fill() focuses and types in one step (no keyboard race); the option is awaited, not guessed by Enter.
      current = `${tag} palette navigates`;
      const target = hrefs.find((h) => h.startsWith("/") && h !== DASH && h.split("/").length === DASH.split("/").length + 1 && !h.includes("#"));
      const name = target ? (await page.locator(`${linkSel}[href="${target}"]`).first().innerText()).trim().split(/\r?\n/)[0] : "";
      if (target && name) {
        await page.keyboard.press("Control+k");
        const pal = page.locator('[data-testid="palette"]');
        await pal.waitFor({ state: "visible", timeout: 5000 });
        await pal.locator("input.palette-input").fill(name);
        await pal.getByRole("option", { name, exact: true }).first().click({ timeout: 15_000 });
        await page.waitForURL((u) => u.pathname.replace(/\/$/, "").endsWith(target.replace(/\/$/, "")), { timeout: 15_000 });
        rows.push({ check: current, result: "ok", detail: target });
      } else rows.push({ check: current, result: "skipped", detail: "no sidebar page to type" });
    } catch (e) { const msg = String(e.message ?? e).split("\n")[0].slice(0, 200); rows.push({ check: current, result: "FAIL", detail: msg }); fail(current, msg); }
  }
  // Free-tier flow (plan 3A): the pages that replaced the licence wall must render for the Smoke user (an internal, unlimited account)
  if (mode === "desktop") {
    for (const [path, sel, what] of [["/onboarding", '[data-testid="onboarding"]', "3-question onboarding"], ["/plan", '[data-testid="plan-page"]', "Plan page"], ["/search-console-reports", '[data-testid="search-console-reports-page"]', "Search Console reports"], ["/redirects", '[data-testid="redirect-cleanup"]', "redirect cleanup"], ["/fixes", '[data-testid="fix-list"]', "speed and duplicate fixes"], ["/client-audit", '[data-testid="client-audit"]', "client audit"], ["", '[data-testid="tool-cards"]', "project tool cards"], ["", '[data-testid="overview-data"]', "Overview shows data (no API-unavailable banner)"], ["/geo/competitors", '[data-testid="competitors"]', "GEO competitors tab"], ["/team", '[data-testid="team-members"]', "team page"], ["/agency", '[data-testid="agency-locked"], [data-testid="agency-clients"]', "agency page"], ["/agency-issues", '[data-testid="agency-issues-locked"], [data-testid="agency-issues-empty"], [data-testid="agency-issues"]', "agency cross-client issues"], ["/quick-wins", '[data-testid="quick-wins"], [data-testid="quick-wins-empty"]', "page-2 quick wins"], ["/merge-planner", '[data-testid="merge-empty"], [data-testid="merge-plan"]', "merge planner"], ["/brand-voice", '[data-testid="voice-form"]', "brand voice"], ["/settings", '[data-testid="alerts-form"]', "alert settings"], ["/guide", '[data-testid="help-link"]', "help link"], ["/monitor", '[data-testid="monitor-panel"]', "site monitor"], ["/migration", '[data-testid="migration-tool"]', "migration assistant"], ["/content-check", '[data-testid="content-checker"]', "content checker"], ["/opportunities", '[data-testid="opportunities"]', "opportunities"], ["/competitor-watch", '[data-testid="competitor-watch"]', "competitor watch"], ["/board", '[data-testid="board"]', "actions board"], ["/integrations", '[data-testid="integrations"]', "integrations"], ["/referral", '[data-testid="referral"]', "referral"], ["/keyword-explorer", '[data-testid="keyword-explorer"]', "keyword explorer"], ["/domain-overview", '[data-testid="domain-overview"]', "domain overview"], ["/keyword-gap", '[data-testid="keyword-gap"]', "keyword gap"], ["/rank-tracker", '[data-testid="rank-tracker"]', "rank tracker"], ["/keyword-map", '[data-testid="keyword-map"]', "keyword map"], ["/keyword-lists", '[data-testid="keyword-lists"]', "saved keyword lists"], ["/aeo", '[data-testid="aeo"]', "AEO"], ["/search-visibility", '[data-testid="search-visibility"]', "search visibility"], ["/where-you-appear", '[data-testid="where-you-appear"]', "where you can appear"], ["/citation-opportunities", '[data-testid="citation-opps"]', "AI citation opportunities"], ["/platform-presence", '[data-testid="platform-presence"]', "platform presence"]]) {
      current = `${tag} ${what}`;
      let lastMsg = "";
      for (let attempt = 0; attempt < 2; attempt++) { // paced visits; one retry after a wait when the edge answered 429
        events.length = 0; lastMsg = "";
        try {
          await page.goto(`${DASH}${path}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
          await page.locator(sel).first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
          await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
          if (events.length) throw new Error(events.slice(0, 3).join(" | "));
          rows.push({ check: current, result: "ok", detail: path || "overview" });
          break;
        } catch (e) { lastMsg = String(e.message ?? e).split("\n")[0].slice(0, 200); if (attempt === 0 && /\b429\b/.test(lastMsg)) { await sleep(12_000); continue; } break; }
      }
      if (lastMsg) { rows.push({ check: current, result: "FAIL", detail: lastMsg }); fail(current, lastMsg); }
      await sleep(250);
    }
    // public sign-up page and a signed-in visit to /licence (old link) must both work
    current = `${tag} sign-up + old licence link`;
    try {
      const pub = await ctx.request.get(`${BASE}${P}/sign-up`); if (!pub.ok()) throw new Error(`sign-up HTTP ${pub.status()}`);
      await page.goto(`/${locale}/licence`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForURL((u) => u.pathname.endsWith("/plan"), { timeout: NAV_TIMEOUT });
      rows.push({ check: current, result: "ok", detail: "200 + redirect to /plan" });
    } catch (e) { const msg = String(e.message ?? e).split("\n")[0].slice(0, 200); rows.push({ check: current, result: "FAIL", detail: msg }); fail(current, msg); }
  }
  // phone bottom nav: visible at phone width, a link works
  if (mode === "mobile") {
    current = `${tag} bottom nav`;
    try {
      await page.goto(DASH, { waitUntil: "domcontentloaded", timeout: 30_000 });
      const bn = page.locator('[data-testid="bottom-nav"]');
      await bn.waitFor({ state: "visible", timeout: NAV_TIMEOUT });
      await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
      const links = await bn.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      const dest = links.find((h) => h && h !== DASH && h !== DASH + "/");
      if (!dest) throw new Error("bottom nav has no link to another page");
      await bn.locator(`a[href="${dest}"]`).first().click({ timeout: 5000 });
      await page.waitForURL((u) => u.pathname.replace(/\/$/, "").endsWith(dest.replace(/\/$/, "")), { timeout: NAV_TIMEOUT });
      rows.push({ check: current, result: "ok", detail: `visible, ${links.length} links, opened ${dest}` });
    } catch (e) { const msg = String(e.message ?? e).split("\n")[0].slice(0, 200); rows.push({ check: current, result: "FAIL", detail: msg }); fail(current, msg); }
  }
  // project switcher + language toggle
  try {
    current = `${tag} switcher`;
    const sw = page.locator("header select").first();
    await sw.waitFor({ state: "visible", timeout: NAV_TIMEOUT });
    const n = await sw.locator("option").count();
    if (n < 1) throw new Error("project switcher has no projects");
    await sw.click({ timeout: 5000 });
    const cur = await sw.inputValue();
    if (n > 1) { const other = await sw.locator("option").evaluateAll((os, c) => os.map((o) => o.value).find((v) => v !== c), cur); await sw.selectOption(other); await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {}); await sw.selectOption(cur); }
    rows.push({ check: `${tag} project switcher`, result: "ok", detail: `${n} project(s)` });
    current = `${tag} language toggle`;
    const other = locale === "en" ? "ar" : "en";
    await page.locator('header [data-testid="locale-toggle"]').first().click({ timeout: 5000 });
    await page.waitForURL((u) => (other === "ar" ? u.pathname.startsWith("/ar") : !u.pathname.startsWith("/ar")), { timeout: NAV_TIMEOUT });
    await page.locator("main").first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
    rows.push({ check: `${tag} language toggle`, result: "ok", detail: `-> ${other}` });
  } catch (e) {
    const msg = String(e.message ?? e).split("\n")[0].slice(0, 200);
    rows.push({ check: current, result: "FAIL", detail: msg });
    fail(current, msg);
  }
  console.log(`${tag}: ${okCount}/${hrefs.filter((h) => h.startsWith("/")).length} links ok`);
  await ctx.close();
}

// 3) the public site (signed out): the pages of plan 2Y render in both languages; the phone shows the sticky bar
async function publicPages(browser) {
  for (const locale of ["en", "ar"]) for (const mode of ["desktop", "mobile"]) {
    const tag = `public ${locale}/${mode}`;
    const ctx = await browser.newContext({ baseURL: BASE, viewport: mode === "mobile" ? { width: 390, height: 800 } : { width: 1280, height: 900 } });
    const page = await ctx.newPage(); const events = [];
    page.on("pageerror", (e) => events.push(`pageerror: ${String(e).slice(0, 160)}`));
    page.on("response", (r) => { const u = r.url(); if (r.status() >= 400 && u.includes("/_next/")) events.push(`HTTP ${r.status()} ${u.replace(BASE, "").slice(0, 100)}`); });
    for (const [path, sel, what] of [["/", '[data-testid="instant-check"] input', "home instant check"], ["/", '[data-testid="explainer"]', "SEO/AEO/GEO explainer"], ["/", '[data-testid="plan-card"]', "plan card"], ["/tour", '[data-testid="tour"]', "60-second tour"], ["/pricing", '[data-testid="plan-card"]', "pricing"], ["/request-licence", '[data-testid="licence-request"]', "licence request"], ["/", '[data-testid="how-it-works"]', "home how it works"], ["/tools", '[data-testid="tools-grid"]', "free tools"], ["/tools/title-meta-preview", '[data-testid="tool-result-meta"]', "meta preview tool"], ["/sample-report", '[data-testid="sample-report"]', "sample report"], ["/resources", '[data-testid="guide-list"]', "guides"], ["/faq", '[data-testid="faq-list"]', "FAQ"], ["/contact", '[data-testid="contact-form"]', "contact form"], ["/status", '[data-testid="status"]', "status page"], ["/changelog", '[data-testid="changelog"]', "changelog"], ["/api-docs", '[data-testid="api-docs"]', "API documentation"], ["/demo", '[data-testid="demo-workspace"]', "public demo workspace"], ["/", '[data-testid="cta-demo"]', "home demo link"], ["/", '[data-testid="trust-ticks"]', "home trust ticks"], ["/free-ai-check?site=example.com", '[data-testid="trust-ticks"]', "AI check trust ticks (pre-filled link)"], ...(mode === "mobile" ? [["/", '[data-testid="mobile-bar"]', "sticky mobile bar"]] : [])]) {
      const where = `${tag} ${what}`; events.length = 0;
      try {
        await page.goto(`${locale === "ar" ? "/ar" : ""}${locale === "ar" && path === "/" ? "" : path}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.locator(sel).first().waitFor({ state: "visible", timeout: NAV_TIMEOUT });
        if (path === "/" && (await page.getAttribute("html", "dir")) !== (locale === "ar" ? "rtl" : "ltr")) throw new Error("wrong text direction");
        await page.waitForLoadState("networkidle", { timeout: NAV_TIMEOUT }).catch(() => {});
        if (events.length) throw new Error(events.slice(0, 3).join(" | "));
        rows.push({ check: where, result: "ok", detail: path });
      } catch (e) { const msg = String(e.message ?? e).split("\n")[0].slice(0, 200); rows.push({ check: where, result: "FAIL", detail: msg }); fail(where, msg); }
    }
    await ctx.close();
  }
  await fetch(`${BASE}/api/public/plans`).catch(() => {}); // warm-up, then best of 3
  let r, ms = Infinity, body = null;
  for (let i = 0; i < 3; i++) { const t = Date.now(); const x = await fetch(`${BASE}/api/public/plans`); const d = Date.now() - t; const b = x.ok ? await x.json().catch(() => null) : null; if (!r || (x.ok && d < ms)) { r = x; ms = d; body = b; } if (x.ok && d < API_MAX_MS) break; await sleep(500 * (i + 1)); }
  const ok = r.ok && ms < API_MAX_MS && body?.free?.projects >= 1;
  rows.push({ check: "api /api/public/plans", result: ok ? "ok" : "FAIL", detail: `${r.status} ${ms} ms` });
  // plan 2T: PWA files and the public API description must answer
  for (const [p, type] of [["/manifest.webmanifest", "json"], ["/sw.js", "javascript"], ["/offline.html", "html"], ["/icons/icon-192.png", "png"], ["/api/v1/openapi.json", "json"]]) {
    const q = await fetch(`${BASE}${p}`); const okq = q.ok && (q.headers.get("content-type") ?? "").includes(type);
    rows.push({ check: `pwa/api ${p}`, result: okq ? "ok" : "FAIL", detail: `${q.status}` }); if (!okq) fail(`pwa/api ${p}`, `HTTP ${q.status} ${q.headers.get("content-type")}`);
  }
  if (!ok) fail("api /api/public/plans", `HTTP ${r.status} in ${ms} ms`);
}

// 3b) clean URLs: home 200, legacy URLs 301 once to the new URL (no chains), signed-out /dashboard goes to sign-in with next, sitemap/hreflang, admin path 404 on the main host, admin host unchanged
async function cleanUrls() {
  const hop = async (path, base = BASE) => { const r = await fetch(`${base}${path}`, { redirect: "manual" }); const loc = r.headers.get("location"); const u = loc ? new URL(loc, base) : null; return { status: r.status, to: u ? u.pathname + u.search : null }; };
  const check = (name, ok, detail) => { rows.push({ check: `clean urls: ${name}`, result: ok ? "ok" : "FAIL", detail }); if (!ok) fail(`clean urls: ${name}`, detail); };
  try {
    for (const p of ["/", "/ar", "/pricing", "/ar/pricing", "/sign-in"]) { const h = await hop(p); check(`${p} serves 200 (no redirect)`, h.status === 200, `HTTP ${h.status}${h.to ? " -> " + h.to : ""}`); }
    for (const [from, to] of [["/welcome", "/"], ["/en", "/"], ["/en/welcome", "/"], ["/ar/welcome", "/ar"], ["/en/pricing", "/pricing"], ["/en/request-licence", "/request-licence"], ["/en/keywords", "/dashboard/keywords"], ["/keywords", "/dashboard/keywords"], ["/ar/keywords", "/ar/dashboard/keywords"], ["/en/site-health?x=1", "/dashboard/site-health?x=1"]]) {
      const h = await hop(from); check(`${from} -> 301 ${to}`, h.status === 301 && h.to === to, `HTTP ${h.status} -> ${h.to}`);
      const t = await hop(to.split("?")[0]); check(`${to.split("?")[0]} is final (no second 301)`, t.status !== 301 && t.status !== 308, `HTTP ${t.status}${t.to ? " -> " + t.to : ""}`);
    }
    for (const [p, to] of [["/dashboard", "/sign-in?next="], ["/dashboard/keywords", "/sign-in?next="], ["/ar/dashboard", "/ar/sign-in?next="]]) { const h = await hop(p); check(`signed-out ${p} -> sign-in with next`, h.status >= 300 && h.status < 400 && (h.to ?? "").startsWith(to), `HTTP ${h.status} -> ${h.to}`); }
    for (const p of ["/en/admin", "/admin", "/ar/admin"]) { const h = await hop(p); check(`${p} is 404 on the main host`, h.status === 404, `HTTP ${h.status}`); }
    const sm = await (await fetch(`${BASE}/sitemap.xml`)).text(); const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    check("sitemap lists unprefixed en + /ar", locs.includes("/") && locs.includes("/pricing") && locs.includes("/ar") && locs.includes("/ar/pricing") && !locs.some((p) => p === "/en" || p.startsWith("/en/") || p.includes("welcome")), `${locs.length} urls`);
    check("sitemap has hreflang en/ar/x-default", /hreflang="ar"/.test(sm) && /hreflang="x-default"/.test(sm), "xhtml:link alternates");
    const html = await (await fetch(`${BASE}/pricing`)).text();
    check("page canonical + hreflang (en unprefixed, ar under /ar)", /rel="canonical" href="[^"]*\/pricing"/.test(html) && /hreflang="ar" href="[^"]*\/ar\/pricing"/i.test(html) && !/\/en\/pricing/.test(html), "/pricing");
  } catch (e) { check("main-host checks ran", false, String(e.message ?? e).slice(0, 160)); }
  // admin host: unchanged semantics (root -> admin dashboard, signed-out admin -> its own sign-in); skipped when it cannot be reached
  const adminBase = process.env.ADMIN_BASE ?? (new URL(BASE).hostname === "ddotsseo.com" ? "https://admin.ddotsseo.com" : null);
  if (adminBase) {
    try {
      const a = await hop("/", adminBase); check("admin host / -> /admin", a.status >= 300 && a.status < 400 && /^(\/ar)?\/admin$/.test(a.to ?? ""), `HTTP ${a.status} -> ${a.to}`);
      const b = await hop("/admin", adminBase); check("admin host /admin signed out -> /sign-in", b.status >= 300 && b.status < 400 && /\/sign-in$/.test(b.to ?? ""), `HTTP ${b.status} -> ${b.to}`);
    } catch (e) { rows.push({ check: "clean urls: admin host", result: "skipped", detail: String(e.message ?? e).slice(0, 100) }); }
  }
}

const browser = await chromium.launch();
try {
  await apiTimings(browser);
  await cleanUrls();
  await publicPages(browser);
  for (const locale of ["en", "ar"]) for (const mode of ["desktop", "mobile"]) if (!process.env.SMOKE_ONLY || process.env.SMOKE_ONLY === `${locale}/${mode}`) await walk(browser, locale, mode);
} catch (e) {
  fail("smoke", String(e.message ?? e).split("\n")[0]);
} finally { await browser.close(); }

if (process.env.SMOKE_FORCE_FAIL === "1") fail("drill", "SMOKE_FORCE_FAIL=1: failing on purpose to exercise the automatic rollback");
console.log("\nresult | check | detail");
for (const r of rows) console.log(`${r.result} | ${r.check} | ${r.detail}`);
console.log(`\nnav-smoke: ${rows.filter((r) => r.result === "ok").length} ok, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
