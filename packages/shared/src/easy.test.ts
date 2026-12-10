import { describe, expect, it } from "vitest";
import { FIX_GUIDES, PAGE_LOCAL_RULES, detectMarket, doNext, guideFor, normaliseSite, progressSummary, weeklyDigestText, fixListRows } from "./easy.js";

describe("easy mode helpers", () => {
  it("every guide has English and Arabic text for every field", () => {
    for (const [id, g] of Object.entries(FIX_GUIDES)) {
      for (const f of [g.what, g.why, ...g.steps, ...(g.wp ? [g.wp] : []), ...(g.shopify ? [g.shopify] : [])]) { expect(f.en.length, id).toBeGreaterThan(5); expect(/[؀-ۿ]/.test(f.ar), `${id} ar`).toBe(true); }
      expect(g.steps.length, id).toBeGreaterThan(0);
    }
  });
  it("unknown rules fall back to a generic guide built from the rule's own recommendation", () => {
    const g = guideFor("some-new-rule", "en", { title: "Odd thing", recommendation: "Do X." });
    expect(g.generic).toBe(true); expect(g.steps[0]).toBe("Do X."); expect(g.what).toContain("Odd thing");
    expect(guideFor("some-new-rule", "ar").generic).toBe(true);
  });
  it("page-local rules are exactly those marked in guides (plus size rules)", () => {
    expect(PAGE_LOCAL_RULES.has("title-missing")).toBe(true);
    expect(PAGE_LOCAL_RULES.has("title-duplicate")).toBe(false);
    expect(PAGE_LOCAL_RULES.has("orphan-in-sitemap")).toBe(false);
  });
  it("detects market from the TLD and defaults to the UAE; Arabic UI wins for language", () => {
    expect(detectMarket("shop.com.sa")).toMatchObject({ country: "SA", lang: "ar" });
    expect(detectMarket("example.ae", "en")).toMatchObject({ country: "AE", lang: "en" });
    expect(detectMarket("example.com", "ar")).toMatchObject({ country: "AE", lang: "ar", basis: "default" });
  });
  it("normalises a site address and rejects junk", () => {
    expect(normaliseSite("Example.com/path?x=1")).toEqual({ rootUrl: "https://example.com/", host: "example.com" });
    expect(normaliseSite("http://www.foo.ae")).toEqual({ rootUrl: "http://www.foo.ae/", host: "foo.ae" });
    for (const bad of ["", "   ", "localhost", "not a url", "ftp://x.com"]) expect(normaliseSite(bad)).toBeNull();
  });
  it("Do this next picks the 3 best actions, quick severe wins first, deterministic", () => {
    const f = [
      { id: "a", ruleId: "redirect-chain", severity: "medium", affected: 5 },
      { id: "b", ruleId: "title-missing", severity: "high", affected: 10 },
      { id: "c", ruleId: "meta-description-missing", severity: "medium", affected: 40 },
      { id: "d", ruleId: "robots-txt-error", severity: "high", affected: 1 },
      { id: "e", ruleId: "h1-missing", severity: "low", affected: 0 },
    ];
    const r = doNext(f, "en");
    expect(r).toHaveLength(3);
    expect(r[0]!.findingId).toBe("b");
    expect(r.map((x) => x.findingId)).not.toContain("e");
    expect(r[0]!.effortLabel).toBe("5 minutes");
    expect(doNext(f, "ar")[0]!.effortLabel).toBe("5 دقائق");
    expect(doNext(f, "en").map((x) => x.findingId)).toEqual(r.map((x) => x.findingId));
  });
  it("progress is null with no critical/high history, never 0 or 100 by default", () => {
    expect(progressSummary([]).percent).toBeNull();
    expect(progressSummary([{ at: "x", open: 0, resolved: 0 }]).percent).toBeNull();
    const p = progressSummary([{ at: "1", open: 10, resolved: 0 }, { at: "2", open: 6, resolved: 4 }]);
    expect(p.percent).toBe(40); expect(p.trend).toEqual([0, 40]);
  });
  it("digest and fix list are written in both languages", () => {
    const d = weeklyDigestText({ project: "example.com", wins: [{ title: "Fixed titles", pages: 4 }], todos: [{ title: "Add meta", effortLabel: "5 minutes" }], link: "https://x/y", lang: "en" });
    expect(d.subject).toContain("example.com"); expect(d.body).toContain("Top 3 wins"); expect(d.body).toContain("Fixed titles (4 pages)");
    const a = weeklyDigestText({ project: "example.com", wins: [], todos: [], link: "https://x/y", lang: "ar" });
    expect(/[؀-ۿ]/.test(a.body)).toBe(true);
    expect(fixListRows([{ severity: "high", title: "T", affected: 2, effort: "5min", urls: ["https://a/1"], steps: ["one", "two"] }], "en")[0]).toMatchObject({ pages_affected: 2, how_to_fix: "one two" });
  });
});
