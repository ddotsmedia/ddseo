// Headless smoke test against the running local app (pnpm local). Screenshots go to docs/private/screens/.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const BASE = process.env.WEB_URL ?? "http://localhost:3010";
const OUT = new URL("../../../docs/private/screens/", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
mkdirSync(OUT, { recursive: true });
const fail = (m) => { console.error("SMOKE FAIL:", m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok -", m); };

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.goto(`${BASE}/en`);
await page.waitForURL(/\/en\/sign-in/);
ok(true, "signed-out visitor is sent to /en/sign-in");
await page.screenshot({ path: OUT + "1-sign-in.png" });
await page.fill('input[name="email"]', "demo@ddseo.local");
await page.fill('input[name="password"]', "Demo12345!");
await page.click('button[type="submit"]');
await page.waitForURL((u) => u.pathname === "/en", { timeout: 20000 });
await page.waitForSelector("text=Open findings by severity");
const body = await page.innerText("body");
ok(/Critical|High|Medium/.test(body) && /\d/.test(body), "Overview shows seeded severity counts");
ok(body.includes("Sample data"), "Overview shows Sample data badge");
ok(body.includes("AI bots can read the page") && body.includes("GPTBot") && body.includes("meta-externalfetcher"), "AI checks show labels and per-bot rows");
ok(body.includes("Not applicable"), "inapplicable checks say Not applicable");
ok(await page.locator("button:disabled", { hasText: "Run crawl" }).count() === 1 && body.includes("Sample project"), "Run crawl disabled on the sample project");
await page.waitForSelector("header >> text=demo@ddseo.local", { timeout: 10000 }).catch(() => {});
ok(await page.locator("header >> text=demo@ddseo.local").count() >= 1, "top bar shows the user email top-right");
ok(body.includes("Top actions by priority") && body.includes("AI readiness checks"), "Overview shows actions and AI checks");
await page.screenshot({ path: OUT + "2-overview.png", fullPage: true });

await page.goto(`${BASE}/en/site-health`);
const rows = await page.locator("tbody tr").count();
ok(rows > 0, `Site Health shows ${rows} rows`);
await page.screenshot({ path: OUT + "3-site-health.png", fullPage: true });
await page.locator("tbody tr a").first().click();
await page.waitForURL(/\/en\/findings\//);
await page.waitForSelector("text=Affected URLs");
ok((await page.innerText("body")).includes("Evidence"), "Finding detail shows evidence");
await page.screenshot({ path: OUT + "4-finding.png", fullPage: true });

await page.goto(`${BASE}/en/actions`);
ok((await page.locator("tbody tr").count()) > 0, "Actions list has rows");
await page.screenshot({ path: OUT + "5-actions.png", fullPage: true });
for (const p of ["keywords", "setup", "projects", "settings", "reports", "geo", "modules/local-seo"]) {
  const r = await page.goto(`${BASE}/en/${p}`);
  ok(r.status() === 200 && (await page.innerText("main")).length > 20, `/en/${p} is not blank`);
}
// Projects -> Add project: success path (suqly) and a real API error shown in the form.
await page.goto(`${BASE}/en/projects`);
const pname = `suqly-${Date.now().toString(36)}`;
await page.fill('input[name="name"]', pname);
await page.fill('input[name="domain"]', "https://suqly.com/");
await page.fill('input[name="country"]', "AE");
await page.selectOption('select[name="lang"]', "en");
const created = page.waitForResponse((r) => r.url().includes("/api/projects") && r.request().method() === "POST");
await page.click('button:has-text("Create project")');
ok((await created).status() === 201, "POST /api/projects returns 201 for suqly");
await page.waitForSelector("text=Project created");
await page.reload();
ok((await page.innerText("main")).includes(pname), "new project is listed");
await page.fill('input[name="domain"]', "ftp://suqly.test/");
await page.click('button:has-text("Create project")');
await page.waitForSelector('form [role="alert"]');
ok(/400: .*rootUrl required/.test(await page.innerText('form [role="alert"]')), "a failing create shows the real API error message");
await page.goto(`${BASE}/ar`);
await page.waitForSelector("text=النقرات, text=الملاحظات المفتوحة", { timeout: 15000 }).catch(() => {});
ok((await page.getAttribute("html", "dir")) === "rtl", "/ar is RTL");
await page.screenshot({ path: OUT + "6-overview-ar.png", fullPage: true });
await browser.close();
console.log("SMOKE OK");
