import { STRINGS, ddseoUrl, evaluate, reportText } from "./evaluate.js";

const lang = (navigator.language || "en").toLowerCase().startsWith("ar") ? "ar" : "en", t = STRINGS[lang];
document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
const $ = (id) => document.getElementById(id);
$("open").textContent = t.open; $("copy").textContent = t.copy; $("privacy").textContent = t.privacy; $("list").textContent = t.checking;

/** Runs inside the tab (isolated world). Reads the page only; nothing leaves the tab except the returned facts. */
function collect() {
  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute("content") ?? null, prop = (p) => document.querySelector(`meta[property="${p}"]`)?.getAttribute("content") ?? null;
  const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { const d = JSON.parse(s.textContent); const items = Array.isArray(d) ? d : d["@graph"] ?? [d]; return { ok: true, types: items.flatMap((i) => [].concat(i?.["@type"] ?? [])).map(String) }; } catch { return { ok: false, types: [] }; } });
  const imgs = [...document.images];
  return {
    url: location.href, lang: document.documentElement.getAttribute("lang"), dir: document.documentElement.getAttribute("dir") || document.body?.getAttribute("dir"),
    title: document.title, description: meta("description"), robotsMeta: meta("robots"), canonical: document.querySelector('link[rel="canonical"]')?.href ?? null,
    h1: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim()).filter(Boolean),
    headings: [...document.querySelectorAll("h1,h2,h3,h4")].map((h) => ({ level: Number(h.tagName[1]), text: h.textContent.trim() })).filter((h) => h.text),
    hreflang: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => ({ lang: l.getAttribute("hreflang"), href: l.href })),
    jsonld, og: { title: prop("og:title"), description: prop("og:description"), image: prop("og:image") },
    images: { total: imgs.length, missingAlt: imgs.filter((i) => !i.hasAttribute("alt")).length }, bodyText: (document.body?.innerText ?? "").slice(0, 4000),
  };
}
/** Same-origin robots.txt fetched from inside the page: null = none (404), undefined = could not be read. */
async function robots() { try { const r = await fetch("/robots.txt", { credentials: "omit", cache: "no-store" }); return r.status === 404 ? null : r.ok ? (await r.text()).slice(0, 200000) : undefined; } catch { return undefined; } }

async function run() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let facts, robotsTxt;
  try {
    facts = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collect }))[0].result;
    robotsTxt = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: robots }))[0].result;
  } catch { $("list").textContent = t.noData; $("open").disabled = true; $("copy").disabled = true; return; }
  try { $("host").textContent = new URL(facts.url).host; } catch { /* ignore */ }
  const items = evaluate(facts, robotsTxt, lang), list = $("list"); list.textContent = "";
  for (const i of items) { const li = document.createElement("li"), tag = document.createElement("span"), b = document.createElement("b"); tag.className = `tag ${i.status}`; tag.textContent = { pass: "✓", fail: "✗", warn: "!", info: "i" }[i.status]; b.textContent = i.title; li.append(tag, b, document.createTextNode(` ${i.detail}`)); list.append(li); }
  $("open").onclick = () => chrome.tabs.create({ url: ddseoUrl(facts.url, lang) });
  $("copy").onclick = async () => { await navigator.clipboard.writeText(reportText(facts.url, items)); $("copy").textContent = "✓"; setTimeout(() => ($("copy").textContent = t.copy), 1200); };
}
run();
