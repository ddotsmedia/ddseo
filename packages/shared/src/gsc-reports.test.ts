import { describe, it, expect } from "vitest";
import { discoverSection, sitemapsSection, richResultsSection, linksSection, crawlStatsSection, manualActionsSection, sectionCsv } from "./gsc-reports.js";

describe("GSC reports (C7b)", () => {
  it("missing data is no_data with no rows, never zero; failures are failed", () => {
    expect(discoverSection([])).toMatchObject({ status: "no_data", rows: [], infoClass: "connected" });
    expect(sitemapsSection([{ subjectType: "gsc_sitemap", subjectId: "s", status: "failed", observedAt: "2026-12-01T00:00:00Z", value: null }])).toMatchObject({ status: "failed", rows: [] });
    expect(crawlStatsSection([])).toMatchObject({ status: "no_data", source: "your server logs", infoClass: "observed" });
    expect(manualActionsSection([])).toMatchObject({ status: "no_data", infoClass: "owner_dated" });
  });
  it("discover rows are dated newest first and keep real values", () => {
    const s = discoverSection([
      { subjectType: "gsc_discover_day", subjectId: "x", status: "ok", observedAt: "2026-11-01T00:00:00Z", value: { clicks: 2, impressions: 40, ctr: 0.05, position: 9 } },
      { subjectType: "gsc_discover_day", subjectId: "x", status: "ok", observedAt: "2026-11-05T00:00:00Z", value: { clicks: 0, impressions: 3, ctr: 0, position: 4 } },
    ]);
    expect(s.status).toBe("ok");
    expect(s.rows.map((r) => r.date)).toEqual(["2026-11-05", "2026-11-01"]);
    expect(s.rows[0]!.clicks).toBe(0);
  });
  it("rich results count valid and invalid items per type", () => {
    const s = richResultsSection([{ subjectType: "gsc_url_inspection", subjectId: "https://x.test/a", status: "ok", observedAt: "2026-12-01T00:00:00Z", value: {
      rich_results: [{ richResultType: "Product", items: [{ issues: [] }, { issues: [{ severity: "ERROR" }] }, { issues: [{ severity: "WARNING" }] }] }] } }]);
    expect(s.rows).toEqual([{ type: "Product", pages: 1, valid_items: 1, invalid_items: 1, items_with_warnings: 1 }]);
  });
  it("internal links rank pages by inbound links from the crawl", () => {
    const s = linksSection([{ url: "https://x.test/a", outlinks: ["https://x.test/b"] }, { url: "https://x.test/c", outlinks: ["https://x.test/b"] }, { url: "https://x.test/b", outlinks: [] }], "2026-12-01T00:00:00Z");
    expect(s.rows[0]).toEqual({ url: "https://x.test/b", internal_links: 2 });
    expect(linksSection([], null).status).toBe("no_data");
  });
  it("CSV keeps the header when empty and leaves missing cells empty", () => {
    expect(sectionCsv(discoverSection([]))).toBe("date,clicks,impressions,ctr,position\n");
    const csv = sectionCsv(sitemapsSection([{ subjectType: "gsc_sitemap", subjectId: "https://x.test/s.xml", status: "ok", observedAt: "2026-12-01T00:00:00Z", value: { submitted: null, indexed: 3 } }]));
    expect(csv.split("\n")[1]).toBe("https://x.test/s.xml,,3,,,");
  });
});
