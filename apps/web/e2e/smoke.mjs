// Headless smoke test against the running local app (pnpm local). Screenshots go to docs/private/screens/.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const BASE = process.env.WEB_URL ?? "http://localhost:3010";
const OUT = new URL("../../../docs/private/screens/", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
mkdirSync(OUT, { recursive: true });
const fail = (m) => { console.error("SMOKE FAIL:", m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok -", m); };

// The smoke test never uses the demo org: it has its own "Smoke" user and org (seeded fixture site, idempotent).
const SMOKE_EMAIL = "smoke@ddseo.local", SMOKE_PASSWORD = "Smoke12345!";
const API = process.env.API_URL ?? "http://127.0.0.1:3001";
await fetch(`${API}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email: SMOKE_EMAIL, password: SMOKE_PASSWORD, name: "Smoke" }) }).catch(() => {});
{
  const { spawnSync } = await import("node:child_process");
  const env = { ...process.env, SEED_ORG: "Smoke" };
  for (const args of [["--filter", "@ddseo/worker", "seed"], ["--filter", "@ddseo/worker", "seed", "member", SMOKE_EMAIL]]) {
    const r = spawnSync("pnpm", args, { env, shell: process.platform === "win32", encoding: "utf8" });
    if (r.status !== 0) fail("could not seed the Smoke org: " + (r.stderr || r.stdout).slice(-300));
  }
}
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.goto(`${BASE}/`);
await page.waitForSelector("text=Start free");
ok(new URL(page.url()).pathname === "/", "the public home is served at / (no redirect)");
ok((await page.request.get(`${BASE}/welcome`, { maxRedirects: 0 })).status() === 301 && (await page.request.get(`${BASE}/en/pricing`, { maxRedirects: 0 })).status() === 301, "legacy /welcome and /en/... answer 301");
ok((await page.innerText("body")).includes("Start free"), "signed-out visitor lands on the public home with the Start free CTA");
await page.screenshot({ path: OUT + "0-welcome.png", fullPage: true });
for (const [p, text] of [["product/geo", "GEO"], ["product/local-seo", "Available now"], ["methodology", "Missing data is not zero"], ["legal/terms", "Draft — owner review"], ["legal/privacy", "PDPL"], ["legal/refund", "Draft — owner review"], ["legal/data-retention", "30 days after expiry"], ["free-audit", "Free 50-page audit"], ["free-ai-check", "Free AI visibility check"], ["request-licence", "Get a Growth key"]]) {
  const r = await page.goto(`${BASE}/${p}`);
  ok(r.status() === 200 && (await page.innerText("main")).includes(text), `public page /${p} renders without signing in`);
}
for (const p of ["", "legal/privacy", "free-audit"]) { await page.goto(`${BASE}/ar${p ? "/" + p : ""}`); ok((await page.getAttribute("html", "dir")) === "rtl" && /[؀-ۿ]/.test(await page.innerText("main")), `/ar/${p} is Arabic RTL`); }
await page.context().addCookies([{ name: "ddseo_mode", value: "expert", url: BASE }]);   // evidence JSON is Expert-only (Simple is the default)
await page.goto(`${BASE}/dashboard/site-health`);
await page.waitForURL(/\/sign-in\?next=/);
ok(true, "private pages still redirect signed-out visitors");
// Free licence request (dev: no mail provider, link returned) -> verified key shown once. The key is revoked at the end.
const lemail = `smoke@${Date.now().toString(36)}.ddseo-smoke.test`;   // unique company domain per run (one licence per company)
await page.goto(`${BASE}/request-licence`);
await page.fill('input[name="email"]', lemail);
await page.click('button:has-text("Send confirmation email")');
await page.waitForSelector("text=Check your email");
const devLink = await page.getAttribute('a[href*="/request-licence/verify"]', "href").catch(() => null);
ok(!!devLink, "licence request sends a verification link (dev shows it when no mail provider is set)");
await page.goto(devLink);
await page.waitForSelector('[data-testid="licence-key"]');
ok(/^DDSEO-/.test((await page.innerText('[data-testid="licence-key"]')).trim()), "verified email shows the licence key once");
await page.goto(`${BASE}/free-ai-check`);
await page.fill('input[aria-label="Website"]', "http://127.0.0.1:1/");
await page.click('button:has-text("Check")');
await page.waitForSelector('[role="alert"]:has-text("could not")');
ok(!/\b4\d\d\b/.test(await page.innerText('[role="alert"]')), "free AI check refuses private targets with a friendly message");
await page.goto(`${BASE}/sign-in`);
await page.screenshot({ path: OUT + "1-sign-in.png" });
await page.fill('input[name="email"]', SMOKE_EMAIL);
await page.fill('input[name="password"]', SMOKE_PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 20000 });
await page.waitForSelector("text=Open findings by severity");
const body = await page.innerText("body");
if (!(/Critical|High|Medium/.test(body) && /d/.test(body))) console.log("DEBUG", JSON.stringify(body.slice(0, 600)));
ok(/Critical|High|Medium/.test(body) && /\d/.test(body), "Overview shows seeded severity counts");
ok(body.includes("Sample data"), "Overview shows Sample data badge");
ok(body.includes("AI readiness checks"), "AI readiness checks listed with labels");
ok(body.includes("Not applicable"), "inapplicable checks say Not applicable");
ok(await page.locator("button:disabled", { hasText: "Run crawl" }).count() === 1 && body.includes("Sample project"), "Run crawl disabled on the sample project");
await page.waitForSelector(`header >> text=${SMOKE_EMAIL}`, { timeout: 10000 }).catch(() => {});
ok(await page.locator(`header >> text=${SMOKE_EMAIL}`).count() >= 1, "top bar shows the user email top-right");
ok(body.includes("Top actions by priority") && body.includes("AI readiness checks"), "Overview shows actions and AI checks");
await page.screenshot({ path: OUT + "2-overview.png", fullPage: true });

await page.context().addCookies([{ name: "ddseo_mode", value: "expert", url: BASE }]);   // evidence JSON is Expert-only (Simple is the default)
await page.goto(`${BASE}/dashboard/site-health`);
const rows = await page.locator("tbody tr").count();
ok(rows > 0, `Site Health shows ${rows} rows`);
await page.screenshot({ path: OUT + "3-site-health.png", fullPage: true });
await page.locator("tbody tr a").first().click();
await page.waitForURL(/\/dashboard\/findings\//);
await page.waitForSelector("text=Affected URLs");
ok((await page.innerText("body")).includes("Evidence"), "Finding detail shows evidence");
await page.screenshot({ path: OUT + "4-finding.png", fullPage: true });

await page.goto(`${BASE}/dashboard/actions`);
ok((await page.locator("tbody tr").count()) > 0, "Actions list has rows");
await page.screenshot({ path: OUT + "5-actions.png", fullPage: true });
for (const p of ["licence", "admin", "keywords", "setup", "projects", "settings", "reports", "geo", "brand", "kpis", "behaviour", "reports/monthly", "analytics", "ai-actions", "prompt-research", "ai-routine", "proof", "backlinks", "roadmap", "local", "changes", "experiments", "content", "reputation", "rendering", "logs", "modules/local-seo"]) {
  const r = await page.goto(`${BASE}${p === "admin" ? "" : "/dashboard"}/${p}`);
  await page.waitForFunction(() => !/^Loading/.test(document.querySelector("main")?.innerText ?? ""), null, { timeout: 20000 }).catch(() => {});
  const mt = await page.innerText("main"); if (!(r.status() === 200 && mt.length > 20)) console.log("DEBUG", p, r.status(), page.url(), JSON.stringify(mt.slice(0, 80)));
  ok(r.status() === 200 && mt.length > 20, `/${p} is not blank`);
}
// Brand page: prompt templates work without saving anything.
await page.goto(`${BASE}/dashboard/brand`);
await page.fill('form:has-text("Prompt ideas") input[name="category"]', "accounting software");
await page.fill('form:has-text("Prompt ideas") input[name="audience"]', "small businesses");
await page.click('button:has-text("Generate prompts")');
await page.waitForSelector("text=accounting software");
ok((await page.locator('form:has-text("Prompt ideas") li').count()) >= 3, "brand page generates best-X-for-Y prompt ideas");
await page.goto(`${BASE}/dashboard/geo`);
ok((await page.innerText("main")).includes("Brand facts"), "GEO links to brand facts");
// KPI target: add, see progress state, remove (cleans up).
await page.goto(`${BASE}/dashboard/kpis`);
await page.fill('input[name="target"]', "5000");
await page.click('button:has-text("Add target")');
await page.waitForSelector('li:has-text("Search clicks (28 days)")');
ok((await page.innerText("main")).includes("Action outcomes"), "KPI target added and outcomes section shown");
while (await page.locator('li:has-text("Search clicks (28 days)") button:has-text("Remove")').count()) { await page.locator('li:has-text("Search clicks (28 days)") button:has-text("Remove")').first().click(); await page.waitForTimeout(600); }
// Projects: create -> Overview of the new project, duplicate blocked, rename, archive (confirm dialog). Always cleans up.
const pname = `suqly-smoke-${Date.now().toString(36)}`;
let createdId = null;
try {
  await page.goto(`${BASE}/dashboard/projects`);
  await page.fill('input[name="name"]', pname);
  await page.fill('input[name="domain"]', `https://${pname}.test/`);
  await page.fill('input[name="country"]', "AE");
  await page.selectOption('select[name="lang"]', "en");
  const created = page.waitForResponse((r) => r.url().includes("/api/projects") && r.request().method() === "POST");
  await page.click('button:has-text("Create project")');
  const cr = await created;
  ok(cr.status() === 201, "POST /api/projects returns 201");
  createdId = (await cr.json()).id;
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.waitForSelector(`h1:has-text("${pname}")`);
  ok(true, "after create the new project's Overview opens");

  await page.goto(`${BASE}/dashboard/projects`);
  ok((await page.inputValue('input[name="domain"]')) === "", "create form is cleared");
  await page.fill('input[name="domain"]', `https://www.${pname.toUpperCase()}.test/x`);
  await page.click('button:has-text("Create project")');
  await page.waitForSelector('form [role="alert"]');
  ok(/A project for .+ already exists —/.test(await page.innerText('form [role="alert"]')) && !/409/.test(await page.innerText('form [role="alert"]')), "duplicate shows a friendly message without the status code");
  await page.click('form [role="alert"] button:has-text("open it")');
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.waitForSelector(`h1:has-text("${pname}")`);
  ok(true, "'open it' opens the existing project's Overview");
  await page.goto(`${BASE}/dashboard/projects`);
  await page.fill('input[name="domain"]', `https://${pname}.test/`);
  await page.click('button:has-text("Create project")');
  await page.waitForSelector('form [role="alert"]');
  await page.fill('input[name="domain"]', "ftp://x.test/");
  await page.click('button:has-text("Create project")');
  await page.waitForFunction(() => /rootUrl required/.test(document.querySelector('form [role="alert"]')?.textContent ?? ""));
  ok(/rootUrl required/.test(await page.innerText('form [role="alert"]')), "a failing create shows the real API error");

  // Double-click on Create must produce exactly one project (button disables while saving; the API also rejects the duplicate).
  const dblName = pname + "-dbl";
  await page.fill('input[name="name"]', dblName);
  await page.fill('input[name="domain"]', `https://${dblName}.test/`);
  let posts = 0, dblId = null;
  page.on("response", async (r) => { if (r.url().includes("/api/projects") && r.request().method() === "POST") { posts++; if (r.status() === 201) dblId = (await r.json()).id; } });
  await page.dblclick('button:has-text("Create project")');
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.waitForTimeout(800);
  ok(posts === 1, `double-click sends one POST (sent ${posts})`);
  if (dblId) {
    const org = await page.evaluate(() => document.cookie.match(/ddseo_ctx=([^:;]+)/)?.[1] ?? "");
    await page.request.post(`${BASE}/api/projects/${dblId}/archive`, { headers: { "x-org-id": org, "content-type": "application/json" }, data: {} });
  }

  await page.goto(`${BASE}/dashboard/projects/${createdId}`);
  await page.fill('input[name="name"]', pname + "-renamed");
  await page.click('button:has-text("Save")');
  await page.waitForSelector("text=Saved.");
  await page.reload();
  ok((await page.innerText("h1")).includes("-renamed"), "rename persists");

  await page.click('button:has-text("Archive project")');
  ok(await page.locator("dialog[open]").count() === 1, "archive asks for confirmation");
  await page.click('dialog button:has-text("Cancel")');
  ok((await page.request.get(`${BASE}/api/projects`, { headers: { "x-org-id": (await page.evaluate(() => document.cookie.match(/ddseo_ctx=([^:;]+)/)?.[1] ?? "")) } })).ok(), "cancel keeps the project");
  await page.click('button:has-text("Archive project")');
  await page.click('dialog button:has-text("Archive")');
  await page.waitForURL((u) => u.pathname === "/dashboard/projects");
  await page.waitForTimeout(500);
  ok(!(await page.innerText("main")).includes(pname), "archived project disappears from the list");
  createdId = null;
} finally {
  if (createdId) {   // a failed run must not leave projects behind
    const org = await page.evaluate(() => document.cookie.match(/ddseo_ctx=([^:;]+)/)?.[1] ?? "");
    await page.request.post(`${BASE}/api/projects/${createdId}/archive`, { headers: { "x-org-id": org, "content-type": "application/json" }, data: {} });
  }
}

// Layout: no horizontal overflow and the sidebar stays in view.
for (const w of [1280, 1024, 900, 800, 768, 760, 390]) {
  await page.setViewportSize({ width: w, height: 800 });
  for (const p of ["", "/projects", "/site-health", "/keywords", "/geo", "/actions", "/welcome", "/methodology", "/compare", "/old-vs-new-seo", "/free-audit", "/request-licence", "/product/geo"]) {
    await page.goto(`${BASE}${["", "/projects", "/site-health", "/keywords", "/geo", "/actions"].includes(p) ? "/dashboard" + p : p === "/welcome" ? "/" : p}`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(over <= 0, `no horizontal overflow at ${w}px on ${p || "/dashboard"}`);
  }
}
await page.setViewportSize({ width: 1280, height: 900 });
await page.context().addCookies([{ name: "ddseo_mode", value: "expert", url: BASE }]);   // evidence JSON is Expert-only (Simple is the default)
await page.goto(`${BASE}/dashboard/site-health`);
ok(await page.locator("aside").first().isVisible(), "sidebar visible");
await page.goto(`${BASE}/ar/dashboard`);
await page.waitForSelector("text=النقرات, text=الملاحظات المفتوحة", { timeout: 15000 }).catch(() => {});
ok((await page.getAttribute("html", "dir")) === "rtl", "/ar is RTL");
await page.screenshot({ path: OUT + "6-overview-ar.png", fullPage: true });
// Admin panel (plan §2U): the local demo account is a platform admin. Dashboard, users, licences, requests, queues and the rest render and are not blank.
{
  const actx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const ap = await actx.newPage();
  await ap.goto(`${BASE}/sign-in`);
  await ap.fill('input[name="email"]', "demo@ddseo.local");
  await ap.fill('input[name="password"]', "Demo12345!");
  await ap.click('button[type="submit"]');
  await ap.waitForURL((u) => u.pathname === "/dashboard", { timeout: 20000 });
  ok(await ap.locator('a:has-text("Admin panel")').first().isVisible().catch(() => false) || (await ap.locator('nav a[href="/admin"]').count()) > 0, "admin sees the Admin section in the sidebar");
  await ap.goto(`${BASE}/admin`);
  await ap.waitForSelector("text=Admin dashboard");
  ok((await ap.innerText("main")).includes("Signups today") && (await ap.locator("figure svg").count()) >= 3, "admin dashboard shows KPI cards and charts");
  await ap.screenshot({ path: OUT + "7-admin-dashboard.png", fullPage: true });
  for (const [path, text] of [["users", "Users"], ["workspaces", "Workspaces"], ["licences", "Licence admin"], ["requests", "Licence requests"], ["projects", "Projects"], ["queues", "Jobs and queues"], ["providers", "Providers"], ["system", "System health"], ["emails", "Emails"], ["settings", "Feature flags and settings"], ["admins", "Admins"], ["audit", "Audit log"]]) {
    const r = await ap.goto(`${BASE}/admin/${path}`);
    ok(r.status() === 200 && (await ap.innerText("main")).includes(text), `/admin/${path} renders`);
  }
  await ap.goto(`${BASE}/admin/users`);
  await ap.fill('input[aria-label="Search…"]', "smoke@");
  ok((await ap.locator("tbody tr").count()) >= 1 && (await ap.innerText("tbody")).includes("smoke@ddseo.local"), "admin users table searches by email");
  await ap.screenshot({ path: OUT + "8-admin-users.png", fullPage: true });
  await ap.goto(`${BASE}/ar/admin`);
  await ap.waitForSelector("text=لوحة الإدارة");
  ok((await ap.getAttribute("html", "dir")) === "rtl", "admin dashboard is Arabic and RTL");
  for (const w of [390, 768]) { await ap.setViewportSize({ width: w, height: 800 }); await ap.goto(`${BASE}/admin/queues`); ok(await ap.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `admin queues has no horizontal page scroll at ${w}px`); }
  // signed-in non-admin sees no admin data
  const denied = await page.goto(`${BASE}/admin`);
  ok(denied.status() === 200 && (await page.innerText("main")).includes("platform admins only"), "a non-admin user only sees the admin-only notice");
  // cleanup: revoke the licence issued by the public flow (the admin session does it)
  const lic = await actx.request.get(`${BASE}/api/admin/licences?batch=public-signup`);
  for (const l of lic.ok() ? await lic.json() : []) if (l.bound_email === lemail) await actx.request.post(`${BASE}/api/admin/licences/${l.id}/revoke`, { data: {} });
  await actx.close();
}
// Theme C polish: Ctrl+K palette opens and navigates; phone bottom nav is visible at 390px and its links work.
await page.goto(`${BASE}/dashboard/actions`);
await page.keyboard.press("Control+k");
await page.waitForSelector('[data-testid="palette"]');
await page.keyboard.type("Fixes");
await page.keyboard.press("Enter");
await page.waitForURL(/\/dashboard\/fixes/);
ok(true, "Ctrl+K palette opens and navigates to Speed and duplicate fixes");
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/dashboard/actions`);
ok(await page.locator('[data-testid="bottom-nav"]').isVisible(), "bottom nav visible at phone width");
await page.click('[data-testid="bottom-nav"] a:has-text("Reports")');
await page.waitForURL(/\/dashboard\/reports/);
ok(true, "bottom nav link opens Reports");
await page.setViewportSize({ width: 1280, height: 900 });
await browser.close();
console.log("SMOKE OK");
