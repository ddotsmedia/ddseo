// Renders the PWA icons (PNG) from apps/web/public/icons/icon.svg with Playwright (installed in apps/web). Run from apps/web: ICON_DIR=public/icons node --input-type=module < ../../scripts/make-icons.mjs
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const dir = (process.env.ICON_DIR ?? "apps/web/public/icons") + "/";
const svg = readFileSync(dir + "icon.svg", "utf8");
const b = await chromium.launch(); const p = await b.newPage();
for (const [name, size, pad] of [["icon-192.png", 192, 0], ["icon-512.png", 512, 0], ["maskable-512.png", 512, 0.12], ["apple-touch-icon.png", 180, 0]]) {
  await p.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * (1 - pad * 2)), off = Math.round(size * pad);
  await p.setContent(`<html><body style="margin:0;background:#0b1d33"><div style="position:absolute;left:${off}px;top:${off}px;width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await p.screenshot({ path: dir + name, omitBackground: false });
}
await b.close();
