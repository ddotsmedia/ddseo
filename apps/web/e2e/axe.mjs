// Colour-contrast (WCAG AA 4.5:1) check with axe on key pages. Run against the local app: pnpm --filter @ddseo/web axe
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const BASE = process.env.WEB_URL ?? "http://localhost:3010";
const API = process.env.API_URL ?? "http://127.0.0.1:3001";
const EMAIL = "smoke@ddseo.local", PASSWORD = "Smoke12345!";
const PAGES = ["/", "/pricing", "/sign-in", "/dashboard", "/admin"];
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
// Signed-in pages: the API sets the session cookie on the shared context jar.
await ctx.request.post(`${API}/api/auth/sign-in/email`, { headers: { "content-type": "application/json", origin: BASE }, data: { email: EMAIL, password: PASSWORD } }).catch(() => {});
const page = await ctx.newPage();
if (process.env.AXE_DEBUG) page.on("framenavigated", (f) => f === page.mainFrame() && console.log("  at", f.url()));
let bad = 0;
for (const p of PAGES) {
  await page.goto(`${BASE}${p}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const res = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  const v = res.violations.flatMap((x) => x.nodes.map((n) => `${n.target.join(" ")} ${n.failureSummary?.split("\n")[0] ?? ""}`));
  console.log(`${v.length === 0 ? "ok" : "FAIL"} - ${p} colour contrast (${v.length} nodes)`);
  v.slice(0, 5).forEach((l) => console.log("   ", l.slice(0, 220)));
  bad += v.length;
}
await browser.close();
if (bad) { console.error(`AXE FAIL: ${bad} contrast nodes`); process.exit(1); }
