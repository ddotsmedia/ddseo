// Admin 2FA journey against a locally running app (never production), admin host simulated with the loopback sub-domain admin.localhost (Host really is ADMIN_HOST):
//   fresh admin without 2FA -> /admin redirects to Settings -> QR + setup key shown -> enrol (TOTP from the key via otplib) -> backup codes -> /admin opens
//   sign out -> sign in requires the code -> /admin opens. A non-admin email is refused on the admin host. 375 px width.
// Re-runs need a FRESH ADMIN_EMAIL each time (an enrolled admin signs in with a code); use free ports (a stray local server on the same port answers 404).
// Local use (API and web started with ADMIN_HOST=admin.localhost, RESEND_API_KEY empty, ADMIN_REQUIRE_2FA unset, ADMIN_EMAILS containing ADMIN_EMAIL):
//   (the API's WEB_ORIGINS must include BASE; API_URL + WEB_URL start the local nginx stand-in on BASE's port). BASE=http://admin.localhost:3120 API_URL=http://127.0.0.1:3101 WEB_URL=http://127.0.0.1:3110 ADMIN_HOST=admin.localhost ADMIN_EMAIL=e2e-admin@ddseo.local node apps/web/e2e/admin-2fa.mjs
import { chromium } from "playwright";
import { generateSync } from "otplib";
import http from "node:http";
const gen = (secret) => generateSync({ secret });

const BASE = (process.env.BASE ?? "http://admin.localhost:3010").replace(/\/$/, "");
const HOST = process.env.ADMIN_HOST ?? "admin.localhost";
const EMAIL = process.env.ADMIN_EMAIL ?? "e2e-admin@ddseo.local";
const PW = "correct-horse-battery";
const failures = [];
// Local stand-in for nginx on the admin host: /api/* goes straight to the API with X-Forwarded-Host, the rest to the web app (as in infra/nginx/ddotsseo.com.conf).
if (process.env.API_URL && process.env.WEB_URL) {
  const api = new URL(process.env.API_URL), web = new URL(process.env.WEB_URL);
  http.createServer((req, res) => { const t = req.url.startsWith("/api/") ? api : web; const up = http.request({ host: t.hostname, port: t.port, path: req.url, method: req.method, headers: { ...req.headers, host: req.headers.host, "x-forwarded-host": req.headers.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); up.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(up); }).listen(Number(new URL(BASE).port));
}
const check = (c, m) => { console.log(`${c ? "ok" : "FAIL"} - ${m}`); if (!c) failures.push(m); };

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 375, height: 800 } });
await ctx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
const page = await ctx.newPage();
// auth calls run inside the browser so the Host header is the admin host
const post = async (_c, path, data) => { const r = await page.evaluate(async ([p, d]) => { const x = await fetch(p, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(d) }); return { status: x.status, ok: x.ok, body: await x.json().catch(() => ({})) }; }, [path, data]); return { status: () => r.status, ok: () => r.ok, json: async () => r.body }; };
await page.goto("/sign-in");

// non-admin refused on the admin host (same generic answer for sign-up and sign-in)
const stranger = `stranger-${Date.now()}@journey.test`;
const su = await post(ctx, "/api/auth/sign-up/email", { email: stranger, password: PW, name: "S" });
check(su.status() === 401, `non-admin sign-up refused on the admin host (${su.status()})`);
check((await post(ctx, "/api/auth/sign-in/email", { email: stranger, password: PW })).status() === 401, "non-admin sign-in refused on the admin host");

// admin signs up (allowed) then must enrol
const a1 = await post(ctx, "/api/auth/sign-up/email", { email: EMAIL, password: PW, name: "Admin" });
const a2 = a1.ok() ? a1 : await post(ctx, "/api/auth/sign-in/email", { email: EMAIL, password: PW });   // re-runs: the account already exists
if (a2.ok() && (await a2.json()).twoFactorRedirect) { console.error("FAIL - this admin is already enrolled from an earlier run: use a fresh ADMIN_EMAIL (listed in the API ADMIN_EMAILS)"); process.exit(1); }
check(a2.ok(), `admin signed in on the admin host (${a2.status()})`);
await page.goto("/admin");
await page.waitForURL(/\/dashboard\/settings/, { timeout: 30_000 }).catch(() => {});
check(/\/dashboard\/settings/.test(page.url()), `admin without 2FA lands on enrolment (at ${page.url()})`);

const card = page.locator('div.card:has(h2:has-text("Two-factor"))');
await card.locator('input[name="password"]').fill(PW);
await card.locator('button:text-is("Turn on")').click();
await page.waitForSelector('[data-testid="totp-qr"]', { timeout: 20_000 });
const secret = (await page.textContent('[data-testid="totp-secret"]')).trim();
check(/^[A-Z2-7]{16,}$/.test(secret), "QR and setup key shown");
check(await page.locator("text=Enter a setup key").count() > 0, "setup-key hint shown");
check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no horizontal scroll at 375 px");
await page.fill('input[name="code"]', gen(secret));
await page.click('button:has-text("Confirm")');
await page.waitForSelector('[data-testid="backup-codes"]', { timeout: 20_000 });
check(true, "backup codes shown once");
await page.click('[data-testid="codes-saved"]');
await page.goto("/admin");
await page.waitForLoadState("networkidle");
check(/\/admin/.test(page.url()), "admin opens after enrolment");

// sign out, sign in again: the code is required
await ctx.clearCookies(); await page.goto("/sign-in");
const si = await post(ctx, "/api/auth/sign-in/email", { email: EMAIL, password: PW });
const body = await si.json();
check(si.ok() && body.twoFactorRedirect === true, "sign-in now asks for the code");
const ver = await post(ctx, "/api/auth/two-factor/verify-totp", { code: gen(secret) });
check(ver.ok(), "code accepted");
await page.goto("/admin");
check(/\/admin/.test(page.url()), "admin opens after code sign-in");

await browser.close();
process.exit(failures.length ? 1 : 0);
if (failures.length) { console.error(`${failures.length} failure(s)`); process.exit(1); }
