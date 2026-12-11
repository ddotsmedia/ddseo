import { describe, it, expect } from "vitest";
import { FREE_LIMITS, VERIFIED_FREE_CRAWL_PAGES, checklistProgress, pageHasVerifyTag, planLimits, suggestPromptsAndKeywords, txtHasVerify, verifyMetaTag, verifyTxtValue } from "./plan.js";
import { LICENCE_LIMITS } from "./licence.js";

describe("plans", () => {
  it("free tier numbers match the owner decision", () => {
    expect(FREE_LIMITS).toMatchObject({ projects: 1, crawledPagesPerMonth: 100, keywordLookupsPerDay: 10, aiPromptRunsPerWeek: 10 });
    expect(planLimits("free", false)?.crawledPagesPerMonth).toBe(100);
    expect(planLimits("free", true)?.crawledPagesPerMonth).toBe(VERIFIED_FREE_CRAWL_PAGES);
  });
  it("growth keeps the licence entitlements; internal is unlimited; free is always below growth", () => {
    expect(planLimits("growth", false)).toEqual({ ...LICENCE_LIMITS });
    expect(planLimits("internal", false)).toBeNull();
    for (const k of Object.keys(FREE_LIMITS) as (keyof typeof FREE_LIMITS)[]) expect(FREE_LIMITS[k]).toBeLessThanOrEqual(LICENCE_LIMITS[k]);
  });
  it("site verification: meta tag and TXT", () => {
    const tok = "abc123_XYZ";
    expect(pageHasVerifyTag(`<html><head>${verifyMetaTag(tok)}</head></html>`, tok)).toBe(true);
    expect(pageHasVerifyTag(`<meta content="${tok}" name="ddseo-site-verification">`, tok)).toBe(true);
    expect(pageHasVerifyTag(`<meta name="ddseo-site-verification" content="other">`, tok)).toBe(false);
    expect(pageHasVerifyTag("<html></html>", "bad token!")).toBe(false);
    expect(txtHasVerify([["x"], [verifyTxtValue(tok)]], tok)).toBe(true);
    expect(txtHasVerify([[verifyTxtValue("nope")]], tok)).toBe(false);
  });
  it("checklist progress", () => {
    expect(checklistProgress({})).toMatchObject({ done: 0, total: 6, next: "site", complete: false });
    expect(checklistProgress({ site: true, audit: true, google: true, prompts: true, keywords: true, team: true })).toMatchObject({ done: 6, complete: true, next: null });
  });
  it("suggestions are editable starting points, capped, and Arabic when asked", () => {
    const en = suggestPromptsAndKeywords({ brand: "Acme", topics: ["crm software", "crm software", "invoicing"], lang: "en" });
    expect(en.prompts.length).toBeLessThanOrEqual(10); expect(en.keywords).toContain("best invoicing");
    expect(suggestPromptsAndKeywords({ brand: "", topics: ["مطاعم"], lang: "ar" }).prompts[0]).toMatch(/[؀-ۿ]/);
  });
});
