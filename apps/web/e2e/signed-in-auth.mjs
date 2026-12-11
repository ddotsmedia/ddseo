// Signed-in users never see the auth forms again (sign-up, sign-in, forgot-password, reset-password).
//   Main host: signed in -> /sign-up, /sign-in, /forgot-password, /reset-password land on /dashboard (/ar/dashboard for Arabic); ?next= (same-origin) is kept.
//   Admin host (simulated with a local nginx stand-in, as in admin-2fa.mjs): a signed-in admin on /sign-in lands on /admin.
// Local use: BASE=http://localhost:3010 node apps/web/e2e/signed-in-auth.mjs
//   Admin-host part runs only when ADMIN_HOST, ADMIN_EMAIL and ADMIN_PASSWORD are set (API and web started with ADMIN_HOST=admin.localhost); otherwise it is reported as skipped.
import { chromium } from "playwright";
import http from "node:http";

const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const PW = "correct-horse-battery";
const failures = [];
const check = (c, m) => { console.log(`${c ? "ok" : "FAIL"} - ${m}`); if (!c) failures.push(m); };

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 375, height: 800 } });
await ctx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
const page = await ctx.newPage();

// Sign up a fresh free account in the browser (cookie stays in the context).
const email = `signed-in-${Date.now()}@e2e.test`;
await page.goto("/sign-up");
const r = await page.evaluate(async ([e, p]) => (await fetch("/api/auth/sign-up/email", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: e, password: p, name: "E2E" }) })).status, [email, PW]);
check(r === 200, `signed-up test account (${r})`);

for (const [path, want] of [["/sign-up", "/dashboard"], ["/sign-in", "/dashboard"], ["/forgot-password", "/dashboard"], ["/reset-password", "/dashboard"], ["/ar/sign-up", "/ar/dashboard"], ["/ar/sign-in", "/ar/dashboard"]]) {
  await page.goto(path);
  await page.waitForURL((u) => new URL(u).pathname.startsWith(want), { timeout: 20_000 }).catch(() => {});
  check(new URL(page.url()).pathname.startsWith(want), `signed in: ${path} -> ${want} (at ${new URL(page.url()).pathname})`);
  check(await page.locator('input[type="password"], input[name="email"]').count() === 0, `signed in: ${path} shows no form`);
}
await page.goto("/sign-in?next=/dashboard/keywords");
await page.waitForURL(/\/dashboard\/keywords/, { timeout: 20_000 }).catch(() => {});
check(/\/dashboard\/keywords$/.test(new URL(page.url()).pathname), `?next= kept on sign-in (at ${new URL(page.url()).pathname})`);
await page.goto("/sign-in?next=//evil.example");
await page.waitForURL(/\/dashboard/, { timeout: 20_000 }).catch(() => {});
check(new URL(page.url()).host === new URL(BASE).host && new URL(page.url()).pathname.startsWith("/dashboard"), "unsafe ?next= refused (stays on the same site)");

// Admin host: a signed-in admin on /sign-in goes to /admin.
const AH = process.env.ADMIN_HOST, AE = process.env.ADMIN_EMAIL, AP = process.env.ADMIN_PASSWORD;
if (AH && AE && AP && process.env.API_URL && process.env.WEB_URL) {
  const api = new URL(process.env.API_URL), web = new URL(process.env.WEB_URL), port = Number(new URL(BASE).port);
  http.createServer((req, res) => { const t = req.url.startsWith("/api/") ? api : web; const up = http.request({ host: t.hostname, port: t.port, path: req.url, method: req.method, headers: { ...req.headers, host: req.headers.host, "x-forwarded-host": req.headers.host } }, (x) => { res.writeHead(x.statusCode, x.headers); x.pipe(res); }); up.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(up); }).listen(port + 0);
  const actx = await browser.newContext({ baseURL: BASE, viewport: { width: 375, height: 800 } });
  const ap = await actx.newPage();
  await ap.goto("/sign-in");
  const s = await ap.evaluate(async ([e, p]) => (await fetch("/api/auth/sign-in/email", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: e, password: p }) })).status, [AE, AP]);
  check(s === 200, `admin signed in on the admin host (${s})`);
  await ap.goto("/sign-in");
  await ap.waitForURL(/\/(ar\/)?(admin|dashboard\/settings)/, { timeout: 20_000 }).catch(() => {});
  check(/\/(ar\/)?(admin|dashboard\/settings)/.test(new URL(ap.url()).pathname), `signed-in admin on admin host /sign-in -> /admin (at ${new URL(ap.url()).pathname})`);
  await actx.close();
} else {
  console.log("skip - admin host (set ADMIN_HOST, ADMIN_EMAIL, ADMIN_PASSWORD, API_URL, WEB_URL)");
}

await browser.close();
if (failures.length) { console.error(`${failures.length} failure(s)`); process.exit(1); }
console.log("signed-in-auth: all checks passed");
