// Easy mode "no dead clicks" test (RUN.md 2X): visits the main app pages as a signed-in user, clicks every enabled button and every in-app link
// and FAILS when a click produces no navigation, no network request and no page change. Local use: BASE=http://localhost:3010 node e2e/dead-clicks.mjs
// Creates its own throw-away user (sign-up) unless SMOKE_EMAIL/SMOKE_PASSWORD are given. Never touches production data unless pointed at it with a smoke user.
import { chromium } from "playwright";

const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const LOCALES = (process.env.LOCALES ?? "en,ar").split(",");
const SKIP = /delete|sign out|log out|حذف|تسجيل الخروج|archive|أرشف/i;   // destructive or session-ending controls are not clicked
const failures = [];
const fail = (where, msg) => { failures.push(`${where}: ${msg}`); console.log(`FAIL ${where}: ${msg}`); };
const ok = (m) => console.log(`ok - ${m}`);

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const email = process.env.SMOKE_EMAIL ?? `dead-${Date.now()}@test.local`;
const password = process.env.SMOKE_PASSWORD ?? "correct-horse-battery";
const boot = await browser.newContext({ baseURL: BASE });
if (!process.env.SMOKE_EMAIL) await boot.request.post(`${BASE}/api/auth/sign-up/email`, { data: { email, password, name: "Dead click" }, headers: { origin: BASE } });
const si = await boot.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: BASE } });
if (!si.ok()) { console.error(`sign-in failed (${si.status()})`); process.exit(2); }
let org = (await (await boot.request.get(`${BASE}/api/orgs`)).json())[0]?.id;
if (!org) org = (await (await boot.request.post(`${BASE}/api/account/workspace`, { data: {}, headers: { origin: BASE } })).json()).orgId;   // free workspace, as the sign-up page does
const state = await boot.storageState();
await boot.close();

async function newPage(locale) {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: state, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: "ddseo_mode", value: "expert", url: BASE }, ...(process.env.EXPECT_TOUR ? [] : [])]);
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
  return { ctx, page };
}

/** Clicks element i of `selector` after loading `path`; dead = no URL change, no request, no DOM change, no dialog within 1.5 s. */
async function probe(page, path, selector, i) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.locator("main").first().waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  const el = page.locator(selector).nth(i);
  if ((await el.count()) === 0 || !(await el.isVisible()) || (await el.isDisabled().catch(() => false))) return { skip: true };
  const label = ((await el.innerText().catch(() => "")) || (await el.getAttribute("aria-label")) || (await el.getAttribute("href")) || selector).trim().replace(/\s+/g, " ").slice(0, 60);
  const href = await el.getAttribute("href");
  if (SKIP.test(label) || (href && (/^(mailto:|tel:|https?:)/.test(href) && !href.startsWith(BASE)) )) return { skip: true, label };
  if ((await el.getAttribute("target")) === "_blank") return { skip: true, label };
  // A submit button of a form with empty required fields shows the browser's validation hint: that is a response, not a dead click.
  if (await el.evaluate((b) => !!b.form && !b.form.checkValidity()).catch(() => false)) return { skip: true, label };
  let reqs = 0, dialog = false, popup = false;
  const onReq = () => reqs++; page.on("request", onReq);
  page.once("dialog", (d) => { dialog = true; d.dismiss().catch(() => {}); });
  page.context().once("page", (p) => { popup = true; p.close().catch(() => {}); });
  await page.evaluate(() => { window.__m = 0; window.__o = new MutationObserver((l) => { window.__m += l.length; }); window.__o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
  const before = page.url();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  await el.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1500);
  page.off("request", onReq);
  const muts = await page.evaluate(() => window.__m ?? 0).catch(() => 1);   // a navigation resets the page: counted as a change
  const dead = page.url() === before && reqs === 0 && muts === 0 && !dialog && !popup;
  return { label, dead };
}

const pages = (l) => { const P = l === "ar" ? "/ar" : ""; return [`${P}/dashboard`, `${P}/dashboard/settings`, `${P}/dashboard/guide`, `${P}/dashboard/projects`, `${P}/dashboard/actions`, `${P}/dashboard/site-health`, `${P}/dashboard/reports`, `${P}/dashboard/plan`, `${P}/dashboard/geo`, `${P}/dashboard/geo/prompts`, `${P}/dashboard/geo/sources`, `${P}/dashboard/geo/models`, `${P}/dashboard/geo/competitors`]; };
// LINKS_ONLY=1 (post-deploy pipeline): never press buttons in the page body, because on the live Smoke workspace a button can start real work (crawls, shares). Links and header controls only.
const SELECTORS = process.env.LINKS_ONLY === "1" ? ["main a[href]", "header button", "header a[href]"] : ["main button:not([disabled])", "main a[href]", "header button", "header a[href]"];
for (const locale of LOCALES) {
  const made = await newPage(locale); const { ctx } = made; let page = made.page;   // page is re-created if Chromium crashes on a heavy page
  // 1) empty workspace: the Overview sends a new account to the 3-question onboarding, which must work end to end
  await page.goto(locale === "ar" ? "/ar/dashboard" : "/dashboard", { waitUntil: "domcontentloaded" });
  if (page.url().includes("/onboarding") || (await page.locator('[data-testid="onboarding"]').count())) {
    await page.locator('[data-testid="onboard-step1"] input').fill("example.com");
    await page.locator('[data-testid="onboard-step1"] button').click();
    await page.locator('[data-testid="onboard-step2"]').waitFor({ state: "visible", timeout: 30_000 }).catch(() => fail(`${locale} onboarding`, "step 2 did not appear"));
    await page.locator('[data-testid="onboard-step2"] button:has-text("Skip"), [data-testid="onboard-step2"] button:has-text("تخطَّ")').first().click();
    await page.locator('[data-testid="onboard-step3"]').waitFor({ state: "visible", timeout: 10_000 }).catch(() => fail(`${locale} onboarding`, "step 3 did not appear"));
    await page.locator('[data-testid="onboard-step3"] button').filter({ hasText: /Skip and start|تخطَّ وابدأ/ }).click();
    await page.locator('[data-testid="tool-cards"]').waitFor({ state: "visible", timeout: 30_000 }).catch(() => fail(`${locale} onboarding`, "project dashboard did not appear after the first audit started"));
    ok(`${locale}: onboarding created a project and opened the dashboard`);
  } else ok(`${locale}: workspace already has a project (onboarding skipped)`);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  const MAX_PER = Number(process.env.MAX_PER ?? 25);   // elements probed per selector and page (the pipeline uses a small number)
  const pageList = process.env.PAGES ? process.env.PAGES.split(",").map((p) => `${locale === "ar" ? "/ar" : ""}/dashboard${p === "home" ? "" : p}`) : pages(locale);
  for (const path of pageList) {
    for (const sel of SELECTORS) {
      const probeCount = await (async () => { try { await page.goto(path, { waitUntil: "domcontentloaded" }); } catch { await page.close().catch(() => {}); page = await ctx.newPage(); await page.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} }); await page.goto(path, { waitUntil: "domcontentloaded" }); } await page.locator("main").first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {}); return page.locator(sel).count(); })();
      for (let i = 0; i < Math.min(probeCount, MAX_PER); i++) {
        const r = await probe(page, path, sel, i).catch((e) => ({ label: `#${i}`, dead: false, err: String(e.message ?? e).split("\n")[0] }));
        if (r.err) fail(`${path} ${sel}[${i}]`, r.err);
        else if (r.dead) fail(`${path} ${sel}[${i}] "${r.label}"`, "dead click: no navigation, request or page change");
      }
    }
    ok(`${path} clicked`);
  }
  await ctx.close();
}
await browser.close();
console.log(failures.length ? `\n${failures.length} dead click(s)` : "\nno dead clicks");
process.exit(failures.length ? 1 : 0);
