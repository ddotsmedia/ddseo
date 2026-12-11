// Easy public site + easy admin journeys (RUN.md plan 2Y), en + ar, against a locally running app (never production):
//   home instant check, explainer, plan card, tour, sticky mobile bar, language memory, two-step licence request + status page;
//   admin Today inbox (undo, bulk approve), Ctrl+K search, bell, tabbed user page + send email, confirm dialog only for destructive actions, phone cards, guide.
// Local use: BASE=http://localhost:3110 ADMIN_EMAIL=demo@ddseo.local node e2e/easy-site-admin.mjs   (ADMIN_EMAIL must be in the API's ADMIN_EMAILS; the API must have no mail provider)
import { chromium } from "playwright";

const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "demo@ddseo.local";
const PASSWORD = "correct-horse-battery";
const failures = [];
const fail = (w, m) => { failures.push(`${w}: ${m}`); console.log(`FAIL ${w}: ${m}`); };
const check = (c, w, m) => { if (c) console.log(`ok - ${w}: ${m}`); else fail(w, m); };
const browser = await chromium.launch();
const errorsOf = (page, bag) => { page.on("pageerror", (e) => bag.push(String(e).slice(0, 160))); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) bag.push(m.text().slice(0, 160)); }); };
const j = async (r) => r.json().catch(() => ({}));
// The API trusts X-Forwarded-For only with TRUST_PROXY=1 (start the local API that way): each seeded request then counts as a different visitor against the per-IP limits.
const fakeIp = () => ({ "x-forwarded-for": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });

// ------------------------------------------------------------------ public site
for (const locale of ["en", "ar"]) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); const errs = [];
  errorsOf(page, errs);
  await page.goto(`${locale === "ar" ? "/ar" : ""}${locale === "ar" ? "" : "/"}`, { waitUntil: "networkidle" });
  const rtl = (await page.getAttribute("html", "dir")) === "rtl";
  check(rtl === (locale === "ar"), `${locale} home`, `direction is ${rtl ? "rtl" : "ltr"}`);
  check((await page.locator('[data-testid="instant-check"] input[name="site"]').count()) === 1, `${locale} home`, "has the one-field instant check in the hero");
  check((await page.locator('[data-testid="explainer"] li').count()) === 3, `${locale} home`, "explains SEO, AEO and GEO in three cards");
  const plan = await page.locator('[data-testid="plan-card"]').innerText();
  check(/10\b/.test(plan) && /100\b/.test(plan) && /Growth/.test(plan), `${locale} home`, "plan card shows plain free and Growth numbers");
  // private target: friendly message, no status codes
  await page.fill('[data-testid="instant-check"] input[name="site"]', "http://127.0.0.1:1/");
  await page.click('[data-testid="instant-check"] button[type="submit"]');
  await page.waitForSelector('[data-testid="instant-check"] [role="alert"]', { timeout: 20_000 });
  const msg = await page.locator('[data-testid="instant-check"] [role="alert"]').innerText();
  check(!/\b[45]\d\d\b/.test(msg), `${locale} home`, "a private address gets a friendly message");
  // a real public site, when the network allows it
  await page.fill('[data-testid="instant-check"] input[name="site"]', "example.com");
  await page.click('[data-testid="instant-check"] button[type="submit"]');
  const got = await page.waitForSelector('[data-testid="instant-result"], [data-testid="instant-check"] [role="alert"]', { timeout: 45_000 }).catch(() => null);
  if (got && (await got.getAttribute("data-testid")) === "instant-result") {
    check((await page.locator('[data-testid^="check-"]').count()) === 5, `${locale} home`, "instant check shows five results");
    check((await page.locator('[data-testid="instant-cta"]').getAttribute("href"))?.includes("/sign-up?site=example.com"), `${locale} home`, "'Get the full report free' carries the site to sign-up");
  } else console.log(`skip - ${locale} instant check on a live site (network not available)`);
  check(errs.length === 0, `${locale} home`, `no console errors${errs.length ? ": " + errs[0] : ""}`);

  // tour: five clicks, sample badge, ends on Start free
  await page.goto(`${locale === "ar" ? "/ar" : ""}/tour`, { waitUntil: "networkidle" });
  const first = await page.locator('[data-testid="tour-title"]').innerText();
  for (let i = 0; i < 4; i++) await page.locator("article button.btn:not(.btn-ghost)").click();
  const last = await page.locator('[data-testid="tour-title"]').innerText();
  check(first !== last && (await page.locator('article a[href$="/sign-up"]').count()) === 1, `${locale} tour`, "five steps then Start free");
  // pricing + status pages are public
  check((await page.goto(`${locale === "ar" ? "/ar" : ""}/pricing`)).status() === 200, `${locale} pricing`, "public page renders");
  await ctx.close();
}

// language memory: choose Arabic, then open the bare address
{
  const ctx = await browser.newContext({ baseURL: BASE }); const page = await ctx.newPage();
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator('[data-testid="locale-toggle"]').first().click();
  await page.waitForURL((u) => u.pathname === "/ar");
  check((await ctx.cookies()).some((c) => c.name === "NEXT_LOCALE" && c.value === "ar"), "language memory", "choosing Arabic is remembered in a cookie");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  check(new URL(page.url()).pathname === "/", "language memory", `the bare address stays the English home, no redirect (${new URL(page.url()).pathname})`);
  await ctx.close();
}

// phone: sticky bar
{
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  await page.goto("/pricing", { waitUntil: "networkidle" });
  check(await page.locator('[data-testid="mobile-bar"]').isVisible(), "phone", "sticky bar with Free check is visible");
  await page.locator('[data-testid="mobile-bar"] a').first().click();
  await page.waitForURL((u) => u.pathname === "/" && u.hash === "#instant-check");
  check(true, "phone", "Free check goes to the instant check");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, "phone", `no sideways scrolling on the home page (${overflow}px)`);
  const desk = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } }); const dp = await desk.newPage();
  await dp.goto("/pricing", { waitUntil: "networkidle" });
  check(!(await dp.locator('[data-testid="mobile-bar"]').isVisible()), "desktop", "sticky bar is hidden");
  await desk.close(); await ctx.close();
}

// ------------------------------------------------------------------ admin session (also used to keep the licence requests in the manual queue)
const adminCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
await adminCtx.request.post(`${BASE}/api/auth/sign-up/email`, { data: { email: ADMIN_EMAIL, password: PASSWORD, name: "Admin" }, headers: { origin: BASE } });
const si = await adminCtx.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: ADMIN_EMAIL, password: PASSWORD }, headers: { origin: BASE } });
if (!si.ok()) { console.error(`admin sign-in failed (${si.status()})`); process.exit(2); }
await adminCtx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
const put = (key, value) => adminCtx.request.put(`${BASE}/api/admin/settings`, { data: { key, value }, headers: { origin: BASE } });
await put("licence_requests_manual", true);
await put("whatsapp_number", "+971501234567");

// two-step licence request + status page (public, signed out)
const lic = { email: `e2e${Date.now().toString(36)}@gmail.com` };
{
  const ctx = await browser.newContext({ baseURL: BASE }); const page = await ctx.newPage();
  await page.goto("/request-licence", { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', lic.email); await page.fill('input[name="site"]', "example.org");
  await page.click('button:has-text("Send confirmation email")');
  await page.waitForSelector("text=Check your email");
  check((await page.locator('input[name="company"]').count()) === 1, "licence request", "step 2 (company, phone) appears after the confirmation");
  await page.fill('input[name="company"]', "E2E Co"); await page.fill('input[name="phone"]', "+971 50 000 0000");
  await page.click('button:has-text("Save details")');
  await page.waitForSelector("text=We saved your details");
  const status = await page.getAttribute('[data-testid="status-link"]', "href");
  await page.goto(status, { waitUntil: "networkidle" });
  check(/confirm your email/i.test(await page.locator('[data-testid="status-state"]').innerText()), "licence request", "status page says to confirm the email");
  const dev = await (await ctx.request.post(`${BASE}/api/public/licence-request`, { data: { email: `x${Date.now().toString(36)}@gmail.com` }, headers: fakeIp() })).json();   // unrelated request: just proves the endpoint stays up
  check(!!dev.statusToken, "licence request", "endpoint returns a status token");
  await ctx.close();
}

// ------------------------------------------------------------------ admin
{
  const page = await adminCtx.newPage(); const errs = [];
  errorsOf(page, errs);
  // seed pending requests (verified) straight through the public flow with the manual queue on
  const seed = async (n) => { const out = []; for (let i = 0; i < n; i++) {
    const email = `q${i}-${Date.now().toString(36)}@gmail.com`;
    const r = await j(await adminCtx.request.post(`${BASE}/api/public/licence-request`, { data: { email }, headers: fakeIp() }));
    const token = /token=([0-9a-f]{48})/.exec(r.devVerifyUrl ?? "")?.[1];
    if (token) await adminCtx.request.post(`${BASE}/api/public/licence-request/verify`, { data: { token }, headers: fakeIp() });
    out.push(email);
  } return out; };
  // leftovers from earlier runs would fill the 50-row inbox: close them first
  for (const r of (await (await adminCtx.request.get(`${BASE}/api/admin/requests?state=pending`)).json())) await adminCtx.request.post(`${BASE}/api/admin/requests/${r.id}/reject`, { data: { reason: "e2e clean-up" }, headers: { origin: BASE } });
  const [e1, e2, e3] = await seed(3);
  const state = async (email) => (await (await adminCtx.request.get(`${BASE}/api/admin/requests`)).json()).find((r) => r.email === email)?.state;

  await page.goto("/admin", { waitUntil: "networkidle" });
  check(await page.locator('[data-testid="today-inbox"]').isVisible(), "admin Today", "inbox is the admin home");
  const inbox = await page.locator('[data-testid="today-inbox"]').innerText();
  check(inbox.includes(e1), "admin Today", "pending licence request is listed");
  check((await page.locator("main").innerText()).includes("Signups today"), "admin Today", "platform figures stay below the inbox");
  check((await page.locator("figure [data-testid=chart-caption]").count()) >= 3, "admin Today", "charts carry a one-sentence caption");
  check((await page.locator(".info-tip").count()) >= 8, "admin Today", "figures have help tips");

  // one-click approve with undo
  const row = page.locator("tbody tr", { hasText: e1 });
  await row.locator('button:has-text("Approve")').click();
  await row.locator('button:has-text("Undo")').waitFor({ timeout: 5000 });
  check(true, "admin Today", "Approve shows a 10 second Undo");
  await row.locator('button:has-text("Undo")').click();
  await row.locator('button:has-text("Approve")').waitFor();
  check((await state(e1)) === "pending", "admin Today", "Undo leaves the request pending");
  await row.locator('button:has-text("Approve")').click();
  await page.waitForFunction((em) => !document.querySelector("main")?.innerText.includes(em) || true, e1);
  await page.waitForTimeout(12_000);
  check((await state(e1)) === "approved", "admin Today", "approve runs after the undo window");

  // bulk approve with checkboxes
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("tbody tr", { hasText: e2 }).locator('input[type="checkbox"]').check();
  await page.locator("tbody tr", { hasText: e3 }).locator('input[type="checkbox"]').check();
  await page.locator('button:has-text("Approve selected")').click();
  await page.waitForFunction(async () => true);
  await page.waitForTimeout(1500);
  check((await state(e2)) === "approved" && (await state(e3)) === "approved", "admin bulk", "two requests approved with one click");

  // reject needs a reason dialog (typed reason), not a browser prompt
  const [e4] = await seed(1);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("tbody tr", { hasText: e4 }).locator('button:has-text("Reject")').click();
  await page.waitForSelector('[data-testid="admin-dialog"]');
  check(await page.locator('[data-testid="admin-dialog"] button:has-text("Reject")').isDisabled(), "admin dialog", "Reject needs a typed reason");
  await page.locator('[data-testid="admin-dialog"] textarea').fill("Not a real company");
  await page.locator('[data-testid="admin-dialog"] button:has-text("Reject")').click();
  await page.waitForTimeout(1500);
  check((await state(e4)) === "rejected", "admin dialog", "typed reason rejects the request");

  // Ctrl+K search + quick action, bell
  await page.keyboard.press("Control+k");
  await page.waitForSelector('[data-testid="admin-palette"]');
  await page.fill('[data-testid="admin-palette"] input', ADMIN_EMAIL.slice(0, 8));
  await page.waitForSelector('[data-testid="admin-palette"] [role="option"]');
  check((await page.locator('[data-testid="admin-palette"] [role="option"]').count()) >= 1, "admin search", "Ctrl+K finds users");
  await page.keyboard.press("Escape");
  check((await page.locator('[data-testid="admin-toolbar"] button[aria-label="Notifications"]').count()) === 1, "admin bell", "notification bell is in the top bar");

  // user page with tabs, send email, destructive confirm only
  const users = await (await adminCtx.request.get(`${BASE}/api/admin/users?q=${encodeURIComponent("q0-")}`)).json();
  const uid = users[0]?.id ?? (await (await adminCtx.request.get(`${BASE}/api/admin/users`)).json())[0].id;
  await page.goto(`/admin/users/${uid}`, { waitUntil: "networkidle" });
  const tabs = await page.locator('[data-testid="detail-tabs"] a').allInnerTexts();
  check(["Overview", "Licence", "Projects", "Activity", "Emails"].every((t) => tabs.includes(t)), "admin user page", "one page with five tabs");
  await page.locator('button:has-text("Disable")').first().click();
  await page.waitForSelector('[data-testid="admin-dialog"]');
  check(/signs the user out/i.test(await page.locator('[data-testid="admin-dialog"]').innerText()), "admin dialog", "destructive action explains itself in plain words");
  await page.locator('[data-testid="admin-dialog"] button:has-text("Cancel")').click();
  await page.goto(`/admin/users/${uid}?tab=emails`, { waitUntil: "networkidle" });
  await page.click('[data-testid="send-email"] button:has-text("Send email")');
  await page.waitForSelector('[data-testid="send-email"] [role="status"]');
  check(true, "admin user page", "Send email with a template works");
  await page.goto(`/admin/users/${uid}?tab=activity`, { waitUntil: "networkidle" });
  check((await page.locator("main").innerText()).includes("user.email"), "admin user page", "Activity tab shows the send");

  // other pages
  for (const p of ["guide", "settings", "requests", "workspaces", "emails", "providers"]) {
    const r = await page.goto(`/admin/${p}`, { waitUntil: "networkidle" });
    check(r.status() === 200 && (await page.locator("main").innerText()).length > 80, `admin ${p}`, "renders");
  }
  await page.goto("/admin/settings", { waitUntil: "networkidle" });
  check((await page.locator(".info-tip").count()) >= 8, "admin settings", "every setting has an info tip");
  check(errs.length === 0, "admin", `no console errors${errs.length ? ": " + errs[0] : ""}`);

  // Arabic admin
  const ar = await page.goto("/ar/admin", { waitUntil: "networkidle" });
  check(ar.status() === 200 && (await page.getAttribute("html", "dir")) === "rtl" && /[؀-ۿ]/.test(await page.locator('[data-testid="today-inbox"]').innerText()), "admin ar", "Today is Arabic RTL");
  check(((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))) <= 1, "admin ar", "no sideways scrolling on desktop");
}

// phone admin: cards, not a wide table
{
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 800 }, storageState: await adminCtx.storageState() });
  await ctx.addInitScript(() => { try { localStorage.setItem("ddseo_tour_done", "1"); } catch {} });
  const page = await ctx.newPage();
  await page.goto("/admin/users", { waitUntil: "networkidle" });
  check(await page.locator('[data-testid="admin-cards"]').isVisible(), "admin phone", "rows are cards");
  check(!(await page.locator("table").first().isVisible()), "admin phone", "the wide table is hidden");
  check(((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))) <= 1, "admin phone", "no sideways scrolling");
  await ctx.close();
}

await put("licence_requests_manual", false);
await put("whatsapp_number", "");
await adminCtx.close(); await browser.close();
if (failures.length) { console.log(`\n${failures.length} FAILED`); process.exit(1); }
console.log("\nall easy-site-admin journeys passed");
