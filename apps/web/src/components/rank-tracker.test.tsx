import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/rank-tracker", useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams("") }));

import { RankChart, RankTracker, rankText, type Tracker } from "./rank-tracker";
import { KeywordMap, type KMap } from "./keyword-map";
import { GUIDE, HELP_FOR } from "@/lib/guide-content";
import { tabGroups } from "@/lib/nav-config";
import { APP_ROUTES, legacyRedirect } from "@/lib/paths";
import { bi } from "@/lib/bi";

const AR = /[؀-ۿ]/;
const dir = join(__dirname, "../app/[locale]/(app)/dashboard");
const row = (o: Partial<Tracker["rows"][number]>) => ({ setId: "s1", setName: "core", tags: ["brand"], engine: "google", device: "desktop", country: "AE", city: null, keyword: "seo dubai", status: "ok", observedAt: "2026-12-02T01:00:00Z", rank: 4, url: "https://a.test/b", lastOkAt: "2026-12-02T01:00:00Z", change: 3, spark: [7, 4], ...o });
const data: Tracker = {
  sets: [{ id: "s1", name: "core", tags: ["brand"], engine: "google", devices: ["desktop", "mobile"], country: "AE", city: "Dubai", depth: 20, schedule: "weekly", youtubeChannel: null }],
  tags: ["brand"], engines: [{ id: "google", enabled: true }, { id: "bing", enabled: false }],
  rows: [row({}), row({ keyword: "never", status: null, rank: null, url: null, change: null, observedAt: null, lastOkAt: null, spark: [] }), row({ keyword: "broken", status: "failed", rank: null, url: null, change: null, lastOkRank: 12, lastOkAt: "2026-12-01T01:00:00Z" })],
  distribution: { top3: 0, p4_10: 1, p11_20: 0, p21_100: 0, outside: 0, total: 1 },
  shareOfVoice: { methodology: "Estimated, not measured.", own: "a.test", rows: [{ domain: "a.test", own: true, share: 0.4, keywords: 2 }, { domain: "r.test", own: false, share: 0.6, keywords: 3 }] },
  features: [{ feature: "ai_overview", present: 2, ownIn: 1, of: 3 }], urlChanges: [{ keyword: "seo dubai", from: "https://a.test/a", to: "https://a.test/b", at: "2026-12-02" }],
};
const kmap: KMap = { keywordsChecked: 3, method: "m", clusters: [{ id: 1, keywords: ["a", "b"], sharedUrls: ["x.test/1"], size: 2 }], mapping: [{ keyword: "a", rank: 5, targetUrl: "https://a.test/p", source: "serp" }, { keyword: "b", rank: null, targetUrl: null, source: null }], cannibalisation: { serp: [{ keyword: "a", pages: ["https://a.test/p", "https://a.test/q"] }], searchConsole: [] } };

describe("rank tracker + keyword map UI (en/ar parity, missing is never a rank)", () => {
  for (const locale of ["en", "ar"] as const) {
    it(`renders every section in ${locale}`, () => {
      const t = renderToString(<RankTracker org="o" project="p" locale={locale} data={data} canWrite filters={{}} />);
      for (const id of ["rank-tracker", "distribution", "rank-table", "share-of-voice", "serp-features", "url-changes", "add-list", "set-settings"]) expect(t, id).toContain(`data-testid="${id}"`);
      const m = renderToString(<KeywordMap org="o" project="p" locale={locale} data={kmap} canWrite />);
      for (const id of ["keyword-map", "clusters", "page-map", "cannibalisation"]) expect(m, id).toContain(`data-testid="${id}"`);
      expect(AR.test(t.replace("العربية", ""))).toBe(locale === "ar");
      expect(AR.test(m.replace("العربية", ""))).toBe(locale === "ar");
      expect(t).not.toMatch(/>\s*#0\s*</);
    });
  }
  it("rank text: never checked / failed / outside / ranked are distinct and never 0", () => {
    const x = bi("en");
    expect(rankText({ status: null, rank: null, lastOkAt: null }, x)).toBe("Not checked yet");
    expect(rankText({ status: "failed", rank: null, lastOkRank: 12, lastOkAt: "2026-12-01T01:00:00Z" }, x)).toBe("Check failed · #12 (2026-12-01)");
    expect(rankText({ status: "ok", rank: null, lastOkAt: null }, x, 20)).toBe("Outside the top 20");
    expect(rankText({ status: "ok", rank: 4, lastOkAt: null }, x)).toBe("#4");
  });
  it("chart draws gaps for failed checks and hollow dots for outside, not positions", () => {
    const html = renderToString(<RankChart locale="en" depth={20} series={[{ at: "2026-12-01", status: "ok", rank: 5 }, { at: "2026-12-02", status: "failed", rank: null }, { at: "2026-12-03", status: "ok", rank: null }, { at: "2026-12-04", status: "ok", rank: 3 }]} />);
    expect(html).toContain('data-testid="rank-chart"');
    expect((html.match(/<circle/g) ?? []).length).toBe(3);
    expect((html.match(/<path/g) ?? []).length).toBe(2);   // two separate line segments around the failed + outside points
    expect(renderToString(<RankChart locale="en" depth={10} series={[]} />)).toContain("No checks yet");
  });
  it("wired: pages exist, nav tabs, guide + help link, clean-URL routes", () => {
    for (const p of ["rank-tracker", "keyword-map"]) {
      expect(existsSync(join(dir, p, "page.tsx"))).toBe(true);
      expect(APP_ROUTES).toContain(p);
      expect(legacyRedirect(`/en/${p}`)).toBe(`/dashboard/${p}`);
      expect(HELP_FOR[`/${p}`]).toBe("rank-tracker");
    }
    expect(GUIDE.find((g) => g.id === "rank-tracker")).toBeTruthy();
    const hrefs = tabGroups("en").flatMap((g) => g.tabs.map((t) => t.href));
    expect(hrefs).toContain("/rank-tracker");
    expect(hrefs).toContain("/keyword-map");
  });
});
