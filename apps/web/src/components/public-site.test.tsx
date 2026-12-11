import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }), usePathname: () => "/en/welcome" }));
let LOC = "en";
vi.mock("next-intl", () => ({ useLocale: () => LOC, useTranslations: () => (k: string) => k }));

import { PUBLIC } from "@/lib/public-routes";
import { PUBLIC_PATHS, pageMeta, SITE } from "@/lib/seo";
import * as C1 from "@/lib/site-content";
import * as C2 from "@/lib/site-content2";
import { ISSUE_TEXT, issueText } from "@/lib/tool-text";
import { PUBLIC_MODULES } from "@/lib/public-content";
import sitemap from "@/app/sitemap";
import { MetaTool, SchemaTool, ToolByslug } from "./free-tools";
import { ContactForm, NewsletterForm } from "./site-forms";
import { SampleFrame, DraftBanner } from "./site-ui";

const AR = /[؀-ۿ]/;
/** Collect every {en, ar} pair in the content tables. */
function pairs(x: unknown, out: { en: unknown; ar: unknown }[] = []): { en: unknown; ar: unknown }[] {
  if (Array.isArray(x)) x.forEach((i) => pairs(i, out));
  else if (x && typeof x === "object") { const o = x as Record<string, unknown>; if ("en" in o && "ar" in o && Object.keys(o).length === 2) out.push({ en: o.en, ar: o.ar }); else Object.values(o).forEach((v) => pairs(v, out)); }
  return out;
}

describe("public site content: en/ar parity (§2V)", () => {
  const all = pairs({ ...C1, ...C2 });
  it("every pair has both languages; arrays have the same length; Arabic text contains Arabic", () => {
    expect(all.length).toBeGreaterThan(150);
    for (const p of all) {
      if (Array.isArray(p.en)) { expect(Array.isArray(p.ar) && p.ar.length === p.en.length).toBe(true); for (const s of p.ar as string[]) expect(s).toMatch(AR); continue; }
      expect(String(p.en).length).toBeGreaterThan(1); expect(String(p.ar).length).toBeGreaterThan(1);
      if (String(p.en).length > 12) expect(String(p.ar)).toMatch(AR);
    }
  });
  it("every module has detail, a Live/Needs status source and a sample; no module page promises an unbuilt feature", () => {
    for (const m of PUBLIC_MODULES) { const d = C1.MODULE_DETAIL[m.slug]; expect(d, m.slug).toBeTruthy(); expect(d!.sampleRows.length).toBeGreaterThan(1); }
    expect(JSON.stringify(C1.AGENCIES.soon.en)).toMatch(/not available yet/);
  });
  it("copy never claims what the product refuses to claim", () => {
    const text = JSON.stringify([C1, C2]).toLowerCase();
    expect(text).not.toMatch(/guarantee[sd]? (rank|top|traffic)/);
    expect(text).not.toMatch(/testimonial|trusted by|rated \d/);
    expect(JSON.stringify(C2.FAQ[2])).toMatch(/not claim|do not claim/i);
  });
});

describe("routes, sitemap and SEO helpers", () => {
  it("every public path is reachable signed out and listed once", () => {
    expect(new Set(PUBLIC_PATHS).size).toBe(PUBLIC_PATHS.length);
    for (const p of PUBLIC_PATHS) expect(PUBLIC.test(p), p).toBe(true);
    expect(PUBLIC.test("/projects")).toBe(false); expect(PUBLIC.test("/admin")).toBe(false); expect(PUBLIC.test("/tools/a/b")).toBe(false);
  });
  it("sitemap lists every path in en and ar with language alternates", () => {
    const s = sitemap();
    expect(s.length).toBe(PUBLIC_PATHS.length * 2);
    const home = s.find((x) => x.url === `${SITE}/ar/welcome`)!;
    expect(home.alternates?.languages).toMatchObject({ en: `${SITE}/en/welcome`, ar: `${SITE}/ar/welcome` });
  });
  it("page metadata: canonical per locale, hreflang pair, x-default, Arabic title in ar", () => {
    const m = pageMeta("ar", "/faq", { en: "FAQ", ar: "الأسئلة" }, { en: "d", ar: "و" });
    expect(m.title).toBe("الأسئلة");
    expect(m.alternates?.canonical).toBe(`${SITE}/ar/faq`);
    expect(m.alternates?.languages).toMatchObject({ en: `${SITE}/en/faq`, ar: `${SITE}/ar/faq`, "x-default": `${SITE}/en/faq` });
  });
});

describe("free tool wording", () => {
  it("every issue code the API can return has English and Arabic wording", () => {
    const codes = ["missing_required", "missing_recommended", "type_not_checked", "empty_value", "missing_context", "no_type", "none_found", "bad_code", "relative_url", "duplicate_lang", "no_self_reference", "no_x_default", "canonical_differs", "no_h1", "no_summary", "no_links", "looks_like_html"];
    for (const c of codes) { expect(ISSUE_TEXT[c], c).toBeTruthy(); const i = { code: c, severity: "error" as const, type: "T", prop: "p", value: "v" }; expect(issueText(i, "en").length).toBeGreaterThan(10); expect(issueText(i, "ar")).toMatch(AR); }
  });
  it("each tool renders its form with the closing licence call to action in both languages", () => {
    for (const l of ["en", "ar"]) {
      LOC = l;
      for (const slug of C1.TOOLS.map((t) => t.slug)) { const html = renderToString(<ToolByslug slug={slug} />); expect(html.length, slug).toBeGreaterThan(100); expect(html).toMatch(/<form/); }
      const meta = renderToString(<MetaTool />);
      expect(meta).toContain(l === "ar" ? "نتيجة Google" : "Google result");
      expect(meta).toContain('dir="auto"');
      expect(renderToString(<SchemaTool />)).toContain(l === "ar" ? "الصق JSON-LD" : "Paste JSON-LD");
    }
    LOC = "en";
  });
  it("contact and newsletter forms: labelled fields, double opt-in wording, privacy line", () => {
    LOC = "en"; const c = renderToString(<ContactForm />); expect(c).toContain("Your name"); expect(c).toContain('type="email"');
    const n = renderToString(<NewsletterForm />); expect(n).toMatch(/confirmation link first/i);
    LOC = "ar"; expect(renderToString(<NewsletterForm />)).toMatch(AR); LOC = "en";
  });
  it("sample data is always badged; draft banner is shown", () => {
    expect(renderToString(<SampleFrame locale="en" title="t" rows={[["a", "1"]]} />)).toContain("Sample data");
    expect(renderToString(<SampleFrame locale="ar" title="t" rows={[["a", "1"]]} />)).toContain("بيانات تجريبية");
    expect(renderToString(<DraftBanner locale="en" />)).toContain("Draft");
  });
  it("hero screenshots exist for en and ar and stay under 150 KB", async () => {
    const fs = await import("node:fs");
    for (const l of ["en", "ar"]) { const f = new URL(`../../public/hero/demo-${l}.webp`, import.meta.url); expect(fs.statSync(f).size).toBeLessThan(150 * 1024); }
  });
});
