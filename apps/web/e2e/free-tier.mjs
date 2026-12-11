// Free-tier journeys (RUN.md plan 3A), en + ar, against a locally running app (never production):
//   new user sign-up -> 3-question onboarding -> first crawl visible in < 3 clicks; free-tier limit with upgrade prompt;
//   licence upgrade from Plan; read-only share link (on, expiry shown, off).
// Local use: BASE=http://localhost:3110 API=http://127.0.0.1:3101 ADMIN_EMAIL=demo@ddseo.local node e2e/free-tier.mjs   (ADMIN_EMAIL must be in the API's ADMIN_EMAILS)
import { chromium } from "playwright";

const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "demo@ddseo.local";
const PASSWORD = "correct-horse-battery";
const failures = [];
const fail = (w, m) => { failures.push(`${w}: ${m}`); console.log(`FAIL ${w}: ${m}`); };
const ok = (m) => console.log(`ok - ${m}`);
const check = (c, w, m) => (c ? ok(`${w}: ${m}`) : fail(w, m));

const browser = await chromium.launch();

// platform admin (needed only to mint a licence key for the upgrade step)
const adminCtx = await browser.newContext({ baseURL: BASE });
await adminCtx.request.post(`${BASE}/api/auth/sign-up/email`, { data: { email: ADMIN_EMAIL, password: PASSWORD, name: "Admin" }, headers: { origin: BASE } });
const adminSignIn = await adminCtx.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: ADMIN_EMAIL, password: PASSWORD }, headers: { origin: BASE } });
if (!adminSignIn.ok()) { console.error(`admin sign-in failed (${adminSignIn.status()}): the admin email must be in ADMIN_EMAILS and use the password ${PASSWORD}`); process.exit(2); }

for (const locale of ["en", "ar"]) {
  const email = `free-${locale}-${Date.now()}@journey.test`;
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));

  // 1) public home offers a free start, no licence wall
  await page.goto(`${locale === "ar" ? "/ar" : ""}${locale === "ar" ? "" : "/"}`);
  check(await page.locator('[data-testid="cta-start-free"]').count() > 0, `${locale} home`, "has the Start free call to action");

  // 2) sign up: no licence key asked; lands on the 3-question onboarding
  await page.goto(`${locale === "ar" ? "/ar" : ""}/sign-up`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 }).catch(() => fail(`${locale} sign-up`, `did not reach onboarding (at ${page.url()})`));
  check(await page.locator('[data-testid="onboarding"]').isVisible().catch(() => false), `${locale} sign-up`, "free workspace created, onboarding open (no licence screen)");
  if (locale === "ar") check((await page.getAttribute("html", "dir")) === "rtl", "ar onboarding", "page is RTL");
  check(await page.locator('[data-testid="onboard-dots"] li').count() === 3, `${locale} onboarding`, "progress dots shown (3)");

  // 3) first crawl visible in < 3 clicks after sign-up: Next, Start now
  let clicks = 0;
  await page.fill('[data-testid="onboard-step1"] input', "example.com");
  await page.click('[data-testid="onboard-step1"] button'); clicks++;
  await page.locator('[data-testid="onboard-step2"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.fill('[data-testid="onboard-step2"] input[placeholder="competitor.com"]', "rival-one.com");
  await page.keyboard.press("Enter");
  await page.locator('[data-testid="onboard-step2"] button').filter({ hasText: /Start the audit now|ابدأ الفحص الآن/ }).click(); clicks++;
  await page.locator('[data-testid="tool-cards"]').waitFor({ state: "visible", timeout: 30_000 }).catch(() => fail(`${locale} first crawl`, "Overview with tool cards did not open"));
  check(clicks < 3, `${locale} first crawl`, `Overview opened after ${clicks} clicks`);
  check(await page.locator('[data-testid="crawl-status"]').count() > 0, `${locale} first crawl`, "crawl state is visible on the Overview");
  check(await page.locator('[data-testid="onboarding-checklist"]').isVisible().catch(() => false), `${locale} overview`, "onboarding checklist widget shown");

  // 4) free-tier limit with an upgrade prompt (server side)
  const orgs = await (await ctx.request.get(`${BASE}/api/orgs`)).json();
  const org = orgs[0].id;
  const second = await ctx.request.post(`${BASE}/api/projects`, { data: { name: "second", rootUrl: "https://second-site.example/" }, headers: { origin: BASE, "x-org-id": org } });
  const body = await second.json().catch(() => ({}));
  check(second.status() === 403 && body.code === "limit_reached" && body.upgrade === true, `${locale} free limit`, `second project refused with an upgrade prompt (HTTP ${second.status()})`);
  await page.goto(`${locale === "ar" ? "/ar" : ""}/dashboard/projects`);
  check(await page.locator("main").first().isVisible(), `${locale} projects`, "projects page still opens on the free plan");

  // 5) Plan page: free tier, usage meters, upgrade with a licence key
  await page.goto(`${locale === "ar" ? "/ar" : ""}/dashboard/plan`);
  await page.locator('[data-testid="plan-page"]').waitFor({ state: "visible", timeout: 15_000 });
  check((await page.locator('[data-testid="usage-meters"]').count()) > 0, `${locale} plan`, "usage meters shown");
  const lic = await adminCtx.request.post(`${BASE}/api/admin/licences`, { data: { count: 1, batch: "journey" }, headers: { origin: BASE } });
  const key = (await lic.json()).keys?.[0];
  if (!key) fail(`${locale} upgrade`, `could not mint a licence key (HTTP ${lic.status()})`);
  else {
    await page.fill('[data-testid="redeem-form"] input[name="key"]', key);
    await page.click('[data-testid="redeem-form"] button');
    await page.waitForFunction(() => /Growth/.test(document.querySelector('[data-testid="tier"]')?.textContent ?? ""), null, { timeout: 15_000 }).catch(() => fail(`${locale} upgrade`, "tier did not change to Growth"));
    check(/Growth/.test((await page.locator('[data-testid="tier"]').textContent()) ?? ""), `${locale} upgrade`, "licence key entered on the Plan page upgrades the workspace in place");
    const third = await ctx.request.post(`${BASE}/api/projects`, { data: { name: "second", rootUrl: "https://second-site.example/" }, headers: { origin: BASE, "x-org-id": org } });
    check(third.status() === 201, `${locale} upgrade`, "the second project is now allowed");
  }

  // 6) share link: on, expiry shown, read-only for an anonymous visitor, off
  await page.goto(`${locale === "ar" ? "/ar" : ""}/dashboard`);
  await page.locator('[data-testid="share-control"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('[data-testid="share-control"] button').first().click();
  const linkBox = page.locator('[data-testid="share-control"] input[readonly]');
  await linkBox.waitFor({ state: "visible", timeout: 15_000 });
  const link = await linkBox.inputValue();
  check(await page.locator('[data-testid="share-status"]').isVisible().catch(() => false), `${locale} share`, "expiry date shown");
  const anon = await browser.newContext({ baseURL: BASE });
  const ap = await anon.newPage();
  await ap.goto(link);
  check(await ap.locator('[data-testid="shared-report"]').isVisible().catch(() => false), `${locale} share`, "anonymous visitor sees the read-only report");
  check((await ap.locator("main form, main input, main textarea").count()) === 0, `${locale} share`, "shared view has no forms or inputs (read-only)");
  await page.locator('[data-testid="share-control"] button').nth(1).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="share-status"]'), null, { timeout: 15_000 }).catch(() => {});
  await ap.goto(link);
  check(await ap.locator('[data-testid="shared-expired"]').isVisible().catch(() => false), `${locale} share`, "link stops working when turned off");
  await anon.close();
  check(errors.length === 0, `${locale} console`, errors.length ? errors.join(" | ") : "no page errors");
  await ctx.close();
}
await adminCtx.close(); await browser.close();
console.log(failures.length ? `\n${failures.length} failure(s)` : "\nfree-tier journeys passed");
process.exit(failures.length ? 1 : 0);
