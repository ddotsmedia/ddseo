import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/keyword-explorer", useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams("") }));

import { DomainOverview, KeywordExplorer, KeywordGap, KeywordLists, type Info } from "./keyword-intel";
import { GUIDE, HELP_FOR } from "@/lib/guide-content";
import { tabGroups } from "@/lib/nav-config";
import { APP_ROUTES, legacyRedirect } from "@/lib/paths";

const AR = /[؀-ۿ]/;
const info = (sample: boolean): Info => ({ sample, domain: "mine.test", rivals: ["r1.test", "r2.test"], markets: [{ code: "AE", name: { en: "United Arab Emirates", ar: "الإمارات" } }, { code: "SA", name: { en: "Saudi Arabia", ar: "السعودية" } }], queries: [{ id: "q", kind: "explore", label: "dental", params: {} }] });
const lists = [{ id: "l1", name: "Core", market: "AE", items: 3 }];
const dir = join(__dirname, "../app/[locale]/(app)/dashboard");

describe("keyword intel UI (en/ar parity, sample badge, nav)", () => {
  for (const locale of ["en", "ar"] as const) {
    it(`renders all four tools in ${locale}`, () => {
      const ar = locale === "ar";
      const html = [
        renderToString(<KeywordExplorer org="o" project="p" locale={locale} info={info(true)} lists={lists} />),
        renderToString(<DomainOverview org="o" project="p" locale={locale} info={info(true)} />),
        renderToString(<KeywordGap org="o" project="p" locale={locale} info={info(true)} lists={lists} />),
        renderToString(<KeywordLists org="o" project="p" locale={locale} info={info(true)} lists={lists} canWrite />),
      ];
      for (const [t, h] of [["keyword-explorer", html[0]], ["domain-overview", html[1]], ["keyword-gap", html[2]], ["keyword-lists", html[3]]] as const) {
        expect(h, t).toContain(`data-testid="${t}"`);
        expect(h).toContain('data-testid="sample-badge"');
        expect(AR.test((h ?? "").replace(/>العربية</g, "><")), t).toBe(ar);
      }
      expect(html[0]).toContain(ar ? "الإمارات" : "United Arab Emirates");
      expect(html[2]).toContain("r1.test");
      expect(html[3]).toContain("Core");
    });
  }
  it("no sample badge when live; viewers get no create form", () => {
    expect(renderToString(<KeywordExplorer org="o" project="p" locale="en" info={info(false)} lists={[]} />)).not.toContain("sample-badge");
    expect(renderToString(<KeywordLists org="o" project="p" locale="en" info={info(false)} lists={[]} canWrite={false} />)).toContain('data-testid="lists-empty"');
  });
  it("routes, tabs, pages and help link exist and use the clean URL scheme", () => {
    for (const r of ["keyword-explorer", "domain-overview", "keyword-gap", "keyword-lists"]) {
      expect(APP_ROUTES).toContain(r);
      expect(existsSync(join(dir, r, "page.tsx")), r).toBe(true);
      expect(legacyRedirect(`/en/${r}`)).toBe(`/dashboard/${r}`);
      expect(legacyRedirect(`/ar/${r}`)).toBe(`/ar/dashboard/${r}`);
      expect(tabGroups("en").some((g) => g.tabs.some((t) => t.href === `/${r}`)), r).toBe(true);
      expect(GUIDE.some((s) => s.id === (HELP_FOR[`/${r}`] ?? "")), r).toBe(true);
    }
    const g = GUIDE.find((s) => s.id === "keyword-research")!;
    expect(g.body.en.length).toBe(g.body.ar.length);
  });
});
