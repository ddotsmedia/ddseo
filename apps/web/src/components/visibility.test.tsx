import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/aeo", useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams("") }));

import { AeoView, CitationsView, PresenceView, PromptTools, VisibilityView, WhereView, type Aeo, type Citations, type Presence, type Vis, type Where } from "./visibility";
import { GUIDE, HELP_FOR } from "@/lib/guide-content";
import { tabGroups } from "@/lib/nav-config";
import { APP_ROUTES, legacyRedirect } from "@/lib/paths";

const AR = /[؀-ۿ]/;
const dir = join(__dirname, "../app/[locale]/(app)/dashboard");
const aeo: Aeo = {
  evidence: { searchesChecked: 3, searchesTracked: 4 },
  questions: [{ question: "What is SEO?", topic: "seo", sources: ["paa", "gsc"], seenIn: 2, ownAnswered: null, volume: null, impressions: 40 }],
  tree: [{ topic: "seo", keyword: "seo dubai", questions: [{ question: "What is SEO?", answerDomains: ["x.test"], ownCited: false }] }],
  snippets: { opportunities: [{ topic: "seo", keyword: "seo dubai", ownRank: 4, snippetDomain: "r.test", snippetUrl: "https://r.test/s", observedAt: "2026-12-01T00:00:00Z" }], owned: 1, checked: 3 },
  aio: { rows: [{ topic: "seo", keyword: "seo dubai", shown: true, ownCited: false }], shown: 1, citesYou: 0, checked: 3 },
  pages: [{ url: "https://a.test/", title: "A", target: true, checks: [{ id: "author", state: "unknown", label: { en: "A named author", ar: "مؤلف مسمّى" }, fix: { en: "Show who wrote it.", ar: "اذكر الكاتب." } }, { id: "dated", state: "fail", label: { en: "A visible date", ar: "تاريخ ظاهر" }, fix: { en: "Show the date.", ar: "اعرض التاريخ." } }], counts: { passed: 0, failed: 1, unknown: 1 } }],
};
const empty: Aeo = { evidence: { searchesChecked: 0, searchesTracked: 0 }, questions: null, tree: null, snippets: null, aio: null, pages: null };
const vis: Vis = { sentiment: { method: "Generated: word-list rules" }, topics: [{ topic: "seo", google: { keywords: 4, checked: 3, top3: 1, top10: 2, best: 2 }, aio: { checked: 3, shown: 2, citesYou: 1 }, ai: [{ surface: "chatgpt", method: "ai_interface", answers: 4, mentions: 2, citations: 1, positive: 1, neutral: 1, negative: 0 }] }, { topic: "new", google: null, aio: null, ai: [] }] };
const where: Where = { engines: { bing: false, youtube: false }, surfaces: ["google", "bing", "aio", "chatgpt", "gemini", "claude", "perplexity", "youtube"], topics: [{ topic: "seo", cells: Object.fromEntries(["google", "bing", "aio", "chatgpt", "gemini", "claude", "perplexity", "youtube"].map((s, i) => [s, { state: (["present", "unknown", "eligible", "missing"] as const)[i % 4]!, evidence: `ev ${s}` }])) as Where["topics"] extends (infer T)[] | null ? T extends { cells: infer C } ? C : never : never }] };
const cit: Citations = { evidence: { answers: 5 }, opportunities: [{ domain: "blog.test", type: null, answers: 3, prompts: ["p"], topics: ["seo"], surfaces: ["chatgpt"], sampleUrl: "https://blog.test/p", competitorsCitedWith: ["r.test"], outreach: "new", note: null }] };
const pres: Presence = { sameAsKnown: false, note: "n", platforms: ["website", "google_business_profile", "bing_places", "youtube", "linkedin", "instagram", "facebook", "x", "tiktok", "wikidata"].map((id) => ({ id, en: id, ar: id, found: null, profileUrl: null, foundBy: null, linkedFromSite: null, nameOk: null, descriptionOk: null, lastActivity: null, activityPublic: ["youtube", "linkedin", "instagram", "facebook", "x", "tiktok"].includes(id), checkedAt: null })) };

describe("AEO / visibility / presence UI (en/ar parity, unknown is never zero)", () => {
  for (const locale of ["en", "ar"] as const) {
    it(`renders every section in ${locale}`, () => {
      const html = [
        renderToString(<AeoView org="o" project="p" locale={locale} data={aeo} />),
        renderToString(<VisibilityView org="o" project="p" locale={locale} data={vis} />),
        renderToString(<WhereView org="o" project="p" locale={locale} data={where} />),
        renderToString(<CitationsView org="o" project="p" locale={locale} data={cit} canWrite />),
        renderToString(<PresenceView org="o" project="p" locale={locale} data={pres} canWrite />),
        renderToString(<PromptTools org="o" cohort="c" topic="seo" schedule="weekly" canWrite locale={locale} />),
      ];
      const [a, v, w, c, p, pt] = html as [string, string, string, string, string, string];
      for (const id of ["aeo", "aeo-questions", "paa-tree", "snippet-opps", "aio-presence", "answer-ready"]) expect(a, id).toContain(`data-testid="${id}"`);
      for (const id of ["search-visibility", "vis-google", "vis-aio", "vis-ai"]) expect(v, id).toContain(`data-testid="${id}"`);
      expect(w).toContain('data-testid="where-you-appear"');
      expect(w).toContain('data-testid="engines-off"');
      expect(c).toContain('data-testid="citation-opps"');
      expect(p).toContain('data-testid="platform-presence"');
      expect(p).toContain('data-testid="no-facts"');
      expect(pt).toContain('data-testid="prompt-tools"');
      for (const h of html) expect(AR.test(h.replace("العربية", "")), `${locale} parity`).toBe(locale === "ar");
      expect((p.match(/<tr/g) ?? []).length).toBe(11);   // header + 10 platforms
      expect(v).not.toMatch(/\d+\s*\/\s*100/);
      expect(a).not.toMatch(/>\s*0\s*</);
    });
  }
  it("empty data shows an explanation, not zeros", () => {
    const e = renderToString(<AeoView org="o" project="p" locale="en" data={empty} />);
    expect((e.match(/data-testid="empty-state"/g) ?? []).length).toBe(5);
    expect(renderToString(<VisibilityView org="o" project="p" locale="en" data={{ ...vis, topics: null }} />)).toContain("Nothing to show yet");
    expect(renderToString(<CitationsView org="o" project="p" locale="en" data={{ evidence: { answers: 0 }, opportunities: null }} canWrite={false} />)).toContain("No AI answers collected yet");
    const noAi = renderToString(<VisibilityView org="o" project="p" locale="en" data={vis} />);
    expect(noAi).toContain("No AI answers collected for this topic yet");
  });
  it("wired: pages exist, nav tabs, guide + help link, clean-URL routes", () => {
    for (const p of ["aeo", "search-visibility", "where-you-appear", "citation-opportunities", "platform-presence"]) {
      expect(existsSync(join(dir, p, "page.tsx")), p).toBe(true);
      expect(APP_ROUTES).toContain(p);
      expect(legacyRedirect(`/en/${p}`)).toBe(`/dashboard/${p}`);
      expect(HELP_FOR[`/${p}`]).toBe("search-visibility");
    }
    expect(GUIDE.find((g) => g.id === "search-visibility")).toBeTruthy();
    for (const l of ["en", "ar"]) {
      const hrefs = tabGroups(l).flatMap((g) => g.tabs.map((t) => t.href));
      for (const p of ["/aeo", "/search-visibility", "/where-you-appear", "/citation-opportunities", "/platform-presence"]) expect(hrefs).toContain(p);
    }
  });
});
