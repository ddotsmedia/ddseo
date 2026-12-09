import { describe, it, expect } from "vitest";
import { mentionRate, citationRate, collectionCoverage, citationSourceShare, priorityScore } from "./metrics.js";
import { ObservationInput, displayValue } from "./observation.js";

const s = (status: any, mentions: boolean, cited: string[] = [], eligible = true) => ({ status, eligible, mentionsBrand: mentions, citedDomains: cited });

describe("AI metrics (blueprint §4)", () => {
  const samples = [s("ok", true, ["ddseoddseo.com"]), s("ok", false, ["a.com", "A.com"]), s("refused", false), s("failed", false), s("ok", true, [], false)];
  it("mention rate excludes failures and ineligible answers", () => {
    expect(mentionRate(samples)).toMatchObject({ numerator: 1, denominator: 2, rate: 0.5, calcVersion: 1 });
  });
  it("citation rate is case-insensitive", () => {
    expect(citationRate(samples, "DDSEODDSEO.COM").rate).toBe(0.5);
  });
  it("coverage reports failures separately", () => {
    const c = collectionCoverage(samples, 8);
    expect(c.numerator).toBe(2); expect(c.denominator).toBe(8); expect(c.failures).toEqual({ refused: 1, failed: 1 });
  });
  it("source share dedupes a domain within one answer", () => {
    expect(citationSourceShare(samples, "a.com")).toMatchObject({ numerator: 1, denominator: 2 });
  });
  it("empty denominator yields null, never 0", () => {
    expect(mentionRate([]).rate).toBeNull();
  });
  it("priority score is bounded", () => {
    expect(priorityScore({ businessRelevance: 1, affectedScope: 1, evidenceConfidence: 1, urgency: 1, effort: 0 })).toBe(100);
  });
});

describe("observations", () => {
  const base = { projectId: "0193f0f4-0000-7000-8000-000000000001", subjectType: "url", subjectId: "https://x.com/", source: "ddseo-crawler", method: "crawl_http", observedAt: new Date(), status: "ok", value: 200 };
  it("rejects estimates without methodology", () => {
    expect(ObservationInput.safeParse({ ...base, infoClass: "estimated" }).success).toBe(false);
  });
  it("rejects a value on a failed observation", () => {
    expect(ObservationInput.safeParse({ ...base, infoClass: "observed", status: "failed" }).success).toBe(false);
  });
  it("display never shows zero for missing data", () => {
    expect(displayValue("no_data", 0)).toBe("—");
  });
});
