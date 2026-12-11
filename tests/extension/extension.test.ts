import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error plain JS module shipped in the extension
import { aiBotAccess, ddseoUrl, evaluate, reportText } from "../../integrations/chrome-extension/evaluate.js";

const facts = (o: object = {}) => ({ url: "https://ex.com/page", lang: "en", dir: "ltr", title: "A good page title for the test", description: "d".repeat(120), robotsMeta: "index,follow", canonical: "https://ex.com/page", h1: ["Heading"], headings: [{ level: 1, text: "Heading" }, { level: 2, text: "Why this?" }], hreflang: [], jsonld: [{ ok: true, types: ["Article"] }], og: { title: "t", description: "d", image: "i" }, images: { total: 2, missingAlt: 0 }, bodyText: "plain english text", ...o });
const by = (items: { id: string; status: string }[], id: string) => items.find((i) => i.id === id)!;

describe("DDSEO Chrome extension logic", () => {
  it("passes a healthy page and flags problems without a score", () => {
    const ok = evaluate(facts(), null, "en");
    expect(ok.every((i: { status: string }) => i.status !== "fail")).toBe(true); expect(by(ok, "ai").status).toBe("pass"); expect(JSON.stringify(ok)).not.toMatch(/score/i);
    const bad = evaluate(facts({ title: "", description: "", h1: [], robotsMeta: "noindex", canonical: null, headings: [{ level: 1, text: "A" }, { level: 4, text: "B" }], jsonld: [{ ok: false, types: [] }], images: { total: 4, missingAlt: 3 } }), null, "en");
    expect(["title", "h1", "robots", "schema"].map((id) => by(bad, id).status)).toEqual(["fail", "fail", "fail", "fail"]);
    expect(by(bad, "canonical").status).toBe("warn"); expect(by(bad, "outline").status).toBe("warn"); expect(by(bad, "images").detail).toMatch(/3 of 4/);
  });
  it("Arabic pages need rtl and an Arabic lang; messages come back in Arabic", () => {
    const text = "هذا نص عربي طويل جدا يتحدث عن خدماتنا ومنتجاتنا وفروعنا في المدينة وخارجها ويشرح طرق التواصل معنا بالتفصيل";
    expect(by(evaluate(facts({ lang: "en", dir: "ltr", bodyText: text }), null, "en"), "lang").status).toBe("fail");
    expect(by(evaluate(facts({ lang: "ar", dir: "rtl", bodyText: text }), null, "en"), "lang").status).toBe("pass");
    expect(by(evaluate(facts({ lang: null }), null, "ar"), "lang").detail).toContain("lang");
    expect(by(evaluate(facts({ title: "" }), null, "ar"), "title").detail).toMatch(/title/);
  });
  it("hreflang self-reference and x-default", () => {
    expect(by(evaluate(facts({ hreflang: [{ lang: "ar", href: "https://ex.com/ar" }] }), null), "hreflang").status).toBe("warn");
    expect(by(evaluate(facts({ hreflang: [{ lang: "en", href: "https://ex.com/page/" }, { lang: "x-default", href: "https://ex.com/" }] }), null), "hreflang").status).toBe("pass");
  });
  it("reads robots.txt for AI crawlers: group matching, wildcard, partial, none, unreadable", () => {
    const txt = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /private/\n\nUser-agent: *\nDisallow:\n";
    const a = Object.fromEntries(aiBotAccess(txt).map((b: { bot: string; status: string }) => [b.bot, b.status]));
    expect(a).toMatchObject({ GPTBot: "blocked", ClaudeBot: "blocked", CCBot: "blocked", PerplexityBot: "partly", "Google-Extended": "allowed" });
    expect(Object.values(Object.fromEntries(aiBotAccess("User-agent: *\nDisallow: /").map((b: { bot: string; status: string }) => [b.bot, b.status]))).every((s) => s === "blocked")).toBe(true);
    expect(aiBotAccess("User-agent: *\nDisallow: /\nAllow: /").every((b: { status: string }) => b.status === "allowed")).toBe(true);
    expect(by(evaluate(facts(), txt), "ai")).toMatchObject({ status: "warn" }); expect(by(evaluate(facts(), txt), "ai").detail).toContain("GPTBot");
    expect(by(evaluate(facts(), undefined), "ai").status).toBe("info");
  });
  it("Open in DDSEO sends only the host name; the report text has every item", () => {
    expect(ddseoUrl("https://www.example.com/secret/path?token=abc#x", "ar")).toBe("https://ddotsseo.com/ar/free-ai-check?site=www.example.com&utm_source=chrome_extension");
    expect(ddseoUrl("not a url")).toBe("https://ddotsseo.com/en/free-ai-check");
    expect(reportText("https://ex.com/", evaluate(facts(), null)).split("\n").length).toBeGreaterThan(10);
  });
  it("the manifest is Manifest V3 with minimal permissions and no remote code or host access", () => {
    const m = JSON.parse(readFileSync(new URL("../../integrations/chrome-extension/manifest.json", import.meta.url), "utf8"));
    expect(m.manifest_version).toBe(3); expect(m.permissions.sort()).toEqual(["activeTab", "scripting"]);
    expect(m.host_permissions).toBeUndefined(); expect(m.content_scripts).toBeUndefined(); expect(m.background).toBeUndefined();
    expect(m.content_security_policy.extension_pages).not.toMatch(/unsafe|https?:/);
    const popup = readFileSync(new URL("../../integrations/chrome-extension/popup.js", import.meta.url), "utf8");
    expect(popup).not.toMatch(/localStorage|chrome\.storage|XMLHttpRequest|sendBeacon/);
    expect((popup.match(/fetch\(/g) ?? []).length).toBe(1);   // only the same-origin robots.txt read inside the tab
  });
});
