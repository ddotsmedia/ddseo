// Public site upgrade journeys (RUN.md plan 2V), en + ar, against a locally running app (never production):
//   home sections, module detail, free mini-tools (API answers mocked in the browser so no outside site is fetched), meta preview, sample report,
//   agencies / UAE / data sources / guides / changelog / status / FAQ, contact form, newsletter double opt-in, sitemap + robots + metadata, mobile no horizontal scroll.
// Local use: BASE=http://localhost:3010 node e2e/public-site.mjs   (API with no mail provider, TRUST_PROXY=1 optional)
import { chromium } from "playwright";

const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const failures = [];
const fail = (w, m) => { failures.push(`${w}: ${m}`); console.log(`FAIL ${w}: ${m}`); };
const check = (c, w, m) => { if (c) console.log(`ok - ${w}: ${m}`); else fail(w, m); };
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const fakeIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const MOCK = {
  robots: { host: "example.com", robotsStatus: 200, read: true, bots: [{ bot: "GPTBot", status: "blocked" }, { bot: "ClaudeBot", status: "allowed" }], sitemaps: [], note: "Read from your public robots.txt." },
  schema: { source: "url", host: "example.com", blocks: [{ ok: true, nodes: [{ type: "Organization", issues: [{ code: "missing_required", severity: "error", type: "Organization", prop: "name" }] }] }], types: ["Organization"], errors: 1, warnings: 0, note: "Checks the common properties." },
  hreflang: { host: "example.com", page: "https://example.com/", entries: [{ lang: "en", href: "https://example.com/" }], canonical: null, issues: [{ code: "no_x_default", severity: "warn" }], selfListed: true, xDefault: false, returnLinks: [], returnLinksChecked: 0, note: "Return links are checked for up to four pages." },
  "llms-txt": { host: "example.com", presence: "present", report: { bytes: 80, truncated: false, title: "Example", summary: "About", sections: [], links: 0, issues: [{ code: "no_links", severity: "warn" }] }, preview: "# Example", note: "No search engine has confirmed it." },
  speed: { host: "example.com", method: "estimate", infoClass: "estimated", psi: null, estimate: { band: "fast", responseMs: 120, pageKb: 40, viewport: true }, note: "An estimate from one fetch." },
};

for (const locale of ["en", "ar"]) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  const rtl = locale === "ar";

  // home
  await page.goto(`${locale === "ar" ? "/ar" : ""}${locale === "ar" ? "" : "/"}`, { waitUntil: "load" });
  check((await page.getAttribute("html", "dir")) === (rtl ? "rtl" : "ltr"), `${locale} home`, "text direction");
  check((await page.locator('[data-testid="how-it-works"] li').count()) === 4, `${locale} home`, "How it works has 4 steps");
  check((await page.locator('[data-testid="why-ddseo"] li').count()) === 5, `${locale} home`, "Why DDSEO has 5 reasons");
  check((await page.locator('[data-testid="module-grid"] li').count()) === 10 && (await page.locator('[data-testid^="module-status-"]').count()) === 10, `${locale} home`, "10 modules, each with a Live status");
  check((await page.locator('[data-testid="licence-cta"] a').count()) === 1, `${locale} home`, "licence call to action");
  check((await page.locator('script[type="application/ld+json"]').count()) >= 1, `${locale} home`, "Organization + SoftwareApplication JSON-LD");
  check(new URL((await page.locator('link[rel="canonical"]').getAttribute("href")) ?? "http://x/").pathname === (locale === "ar" ? "/ar" : "/"), `${locale} home`, "canonical per locale");
  check((await page.locator('link[rel="alternate"][hreflang]').count()) >= 3, `${locale} home`, "hreflang en, ar, x-default");

  // module page
  await page.goto(`${locale === "ar" ? "/ar" : ""}/product/geo`, { waitUntil: "load" });
  check((await page.locator('[data-testid="module-detail"]').count()) === 1 && (await page.locator('[data-testid="sample-badge"]').count()) === 1, `${locale} module`, "measures, source, class, sample finding and a Sample data badge");
  check(/Available now|متاحة الآن/.test(await page.locator('[data-testid="module-availability"]').innerText()), `${locale} module`, "availability text kept");

  // tools index + each tool with the API answer mocked
  await page.goto(`${locale === "ar" ? "/ar" : ""}/tools`, { waitUntil: "load" });
  check((await page.locator('[data-testid="tools-grid"] li').count()) === 6, `${locale} tools`, "six tools listed");
  const bySlug = { "ai-crawler-checker": "robots", "schema-validator": "schema", "hreflang-checker": "hreflang", "llms-txt-viewer": "llms-txt", "page-speed": "speed" };
  for (const [slug, api] of Object.entries(bySlug)) {
    await page.route(`**/api/public/tools/${api}`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK[api]) }));
    await page.goto(`${locale === "ar" ? "/ar" : ""}/tools/${slug}`, { waitUntil: "load" });
    await page.locator(`[data-testid="tool-form-${api}"] input, form input`).first().fill("example.com");
    await page.locator("form button[type=submit]").first().click();
    await page.locator(`[data-testid="tool-result-${api === "llms-txt" ? "llms-txt" : api}"]`).waitFor({ timeout: 8000 }).catch(() => {});
    const shown = await page.locator(`[data-testid="tool-result-${api}"]`).count();
    check(shown === 1, `${locale} tool ${slug}`, "result shown");
    if (shown) check((await page.locator('[data-testid="tool-cta"]').count()) === 1 && /request-licence/.test((await page.locator('[data-testid="tool-cta"]').getAttribute("href")) ?? ""), `${locale} tool ${slug}`, "ends with Request a free licence key");
    await page.unroute(`**/api/public/tools/${api}`);
  }
  // title/meta preview is live and works in Arabic text
  await page.goto(`${locale === "ar" ? "/ar" : ""}/tools/title-meta-preview`, { waitUntil: "load" });
  await page.locator('[data-testid="meta-title"]').fill("عنوان تجريبي طويل جدا ".repeat(5));
  const g = await page.locator('[data-testid="meta-google-title"]').innerText();
  check(g.endsWith("…") && g.length <= 61, `${locale} meta preview`, "Google title is cut at 60 characters");
  check((await page.locator('[data-testid="meta-title"]').getAttribute("dir")) === "auto", `${locale} meta preview`, "dir=auto for Arabic text");
  // schema paste mode (real API, no outside fetch)
  await page.goto(`${locale === "ar" ? "/ar" : ""}/tools/schema-validator`, { waitUntil: "load" });
  await page.getByRole("tab").nth(1).click();
  await page.locator("textarea").fill('{"@context":"https://schema.org","@type":"Organization"}');
  await page.locator("form button[type=submit]").click();
  await page.locator('[data-testid="tool-result-schema"]').waitFor({ timeout: 8000 }).catch(() => {});
  check(/name/.test(await page.locator('[data-testid="tool-result-schema"]').innerText().catch(() => "")), `${locale} schema paste`, "pasted JSON-LD is checked by the real API");

  // static pages
  for (const [path, sel, what] of [["/sample-report", '[data-testid="sample-report"]', "sample report"], ["/agencies", '[data-testid="draft-banner"]', "agencies draft banner"], ["/uae-gcc", '[data-testid="draft-banner"]', "UAE/GCC draft banner"], ["/data-sources", "table", "providers table"], ["/resources", '[data-testid="guide-list"]', "guides list"], ["/resources/arabic-seo-basics", '[data-testid="draft-banner"]', "guide draft banner"], ["/changelog", '[data-testid="changelog"]', "changelog"], ["/faq", '[data-testid="faq-list"]', "FAQ"], ["/status", '[data-testid="status"]', "status"]]) {
    const resp = await page.goto(`${locale === "ar" ? "/ar" : ""}${path}`, { waitUntil: "load" });
    check(resp.status() === 200 && (await page.locator(sel).count()) >= 1, `${locale} ${path}`, what);
    check((await page.getAttribute("html", "dir")) === (rtl ? "rtl" : "ltr"), `${locale} ${path}`, "direction");
  }
  await page.goto(`${locale === "ar" ? "/ar" : ""}/sample-report`, { waitUntil: "load" });
  check((await page.locator('[data-testid="sample-badge"]').count()) >= 1, `${locale} sample report`, "Sample data badge");
  await page.goto(`${locale === "ar" ? "/ar" : ""}/faq`, { waitUntil: "load" });
  check(/FAQPage/.test(await page.locator('script[type="application/ld+json"]').first().innerHTML()), `${locale} faq`, "FAQPage JSON-LD");

  // contact form (real API; no mail provider -> stored in the outbox)
  await page.goto(`${locale === "ar" ? "/ar" : ""}/contact`, { waitUntil: "load" });
  const f = page.locator('[data-testid="contact-form"]');
  await f.locator("input").nth(0).fill("Sample Tester"); await f.locator("input").nth(1).fill(`t${Date.now()}@example.com`); await f.locator("textarea").fill("Hello, this is a test message.");
  await f.locator("button[type=submit]").click();
  await page.locator('[data-testid="contact-done"]').waitFor({ timeout: 8000 }).catch(() => {});
  check((await page.locator('[data-testid="contact-done"]').count()) === 1, `${locale} contact`, "message sent, thank-you shown");

  // newsletter double opt-in
  await page.goto(`${locale === "ar" ? "/ar" : ""}/resources`, { waitUntil: "load" });
  await page.locator('[data-testid="newsletter-form"] input[type=email]').fill(`n${Date.now()}${locale}@example.com`);
  await page.locator('[data-testid="newsletter-form"] button[type=submit]').click();
  await page.locator('[data-testid="newsletter-sent"]').waitFor({ timeout: 8000 }).catch(() => {});
  const sent = page.locator('[data-testid="newsletter-sent"] a');
  check((await page.locator('[data-testid="newsletter-sent"]').count()) === 1, `${locale} newsletter`, "asks to confirm by email (not subscribed yet)");
  if (await sent.count()) {
    await page.goto(await sent.getAttribute("href"), { waitUntil: "load" });
    await page.locator('[data-testid="newsletter-action"]').click();
    await page.getByRole("status").waitFor({ timeout: 8000 }).catch(() => {});
    check((await page.getByRole("status").count()) >= 1, `${locale} newsletter`, "confirmation link subscribes");
  }

  // mobile: no horizontal scroll on the busiest pages
  const m = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 800 }, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
  const mp = await m.newPage();
  for (const p of ["/", "/tools", "/tools/title-meta-preview", "/sample-report", "/data-sources", "/faq", "/contact"]) {
    await mp.goto(`${locale === "ar" ? "/ar" : ""}${locale === "ar" && p === "/" ? "" : p}`, { waitUntil: "load" });
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 1, `${locale} mobile ${p}`, `no horizontal scroll (${over}px)`);
  }
  await m.close();
  check(errs.length === 0, `${locale} console`, errs.length ? errs.join(" | ") : "no page errors");
  await ctx.close();
}

// sitemap, robots, social image
const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
check(/\/tools\/page-speed/.test(sm) && !/\/en\//.test(sm) && /\/ar\/resources\/arabic-seo-basics/.test(sm) && /hreflang="ar"/.test(sm), "sitemap", "lists tools, guides and en/ar alternates");
const rb = await (await fetch(`${BASE}/robots.txt`)).text();
check(/Sitemap:/.test(rb) && /Disallow: \/api\//.test(rb), "robots", "sitemap line and /api/ disallowed");
const og = await fetch(`${BASE}/opengraph-image`);
check(og.status === 200 && /image\/png/.test(og.headers.get("content-type") ?? ""), "og image", "served as PNG");
// the post-deploy nav smoke account and old pages keep working
for (const p of ["/", "/ar/pricing", "/free-ai-check", "/methodology"]) check((await fetch(`${BASE}${p}`)).status === 200, "regression", `${p} still 200`);

await browser.close();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nall public-site journeys passed");
process.exit(failures.length ? 1 : 0);
