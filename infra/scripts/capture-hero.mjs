// Captures the public demo workspace (sample data) as hero images, en + ar (RTL), into apps/web/public/hero/.
// Run locally: start the web app (pnpm --filter @ddseo/web dev), then `node infra/scripts/capture-hero.mjs` (BASE default http://localhost:3010).
// Output is WebP when sharp is resolvable (it ships with Next), else JPEG. Each file must stay < 150 KB.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, statSync } from "node:fs";
const web = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { chromium } = web("playwright");
let sharp = null;
try { sharp = createRequire(web.resolve("next/package.json"))("sharp"); } catch {}
const BASE = (process.env.BASE ?? "http://localhost:3010").replace(/\/$/, "");
const OUT = new URL("../../apps/web/public/hero/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
for (const locale of ["en", "ar"]) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 1, locale });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/${locale}/demo`, { waitUntil: "networkidle" });
  const png = await page.locator("[data-testid=demo-workspace]").screenshot({ type: "png" });
  const ext = sharp ? "webp" : "jpg";
  const buf = sharp ? await sharp(png).resize({ width: 960 }).webp({ quality: 72 }).toBuffer() : await page.locator("[data-testid=demo-workspace]").screenshot({ type: "jpeg", quality: 70 });
  const name = `demo-${locale}.${ext}`;
  writeFileSync(new URL(name, OUT), buf);
  const kb = Math.round(statSync(new URL(name, OUT)).size / 1024);
  console.log(`${name} ${kb} KB`);
  if (kb >= 150) { console.error("too large"); process.exitCode = 1; }
  await ctx.close();
}
await browser.close();
