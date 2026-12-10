import { describe, it, expect } from "vitest";
import { buildRoadmap, checklistRows, rollingSeries, toCsv, type RoadmapFinding } from "./roadmap.js";

const f = (ruleId: string, severity: RoadmapFinding["severity"], pages: number, state = "open"): RoadmapFinding => ({ ruleId, title: `${ruleId} title`, severity, pages, state });
const blockers = new Set(["http-error-status", "noindex-in-sitemap"]);
describe("roadmap and checklist", () => {
  it("orders phases foundations-first and puts every open finding in exactly one phase", () => {
    const fs = [f("title-missing", "medium", 30), f("http-error-status", "high", 5), f("schema-json-invalid", "high", 8), f("redirect-chain", "high", 12), f("noindex-in-sitemap", "critical", 2), f("meta-description-missing", "low", 90), f("resolved-thing", "high", 1, "resolved")];
    const r = buildRoadmap(fs, blockers);
    expect(r.map((p) => p.phase)).toEqual(["foundations", "technical", "answers", "content"]);
    expect(r[0]!.items.map((x) => x.ruleId)).toEqual(["noindex-in-sitemap", "http-error-status"]);     // critical before high
    expect(r[1]!.items.map((x) => x.ruleId)).toEqual(["redirect-chain"]); expect(r[2]!.items.map((x) => x.ruleId)).toEqual(["schema-json-invalid"]);
    expect(r[3]!.items.map((x) => x.ruleId)).toEqual(["title-missing", "meta-description-missing"]);
    expect(r.reduce((a, p) => a + p.rules, 0)).toBe(6);
    expect(JSON.stringify(r)).not.toMatch(/score/i);
  });
  it("checklist has critical/high/medium only, largest first within a severity; CSV escapes quotes, commas and formula starters", () => {
    const rows = checklistRows([f("a", "medium", 5), f("b", "critical", 1), f("c", "low", 99), f("d", "high", 7), f("e", "high", 9, "in_action")]);
    expect(rows.map((r) => r.rule)).toEqual(["b", "e", "d", "a"]); expect(rows[1]!.status).toBe("in progress");
    const csv = toCsv([{ issue: 'Title "A", B', pages: 3 }, { issue: "=HYPERLINK(\"x\")", pages: 1 }]);
    expect(csv).toBe('issue,pages\r\n"Title ""A"", B",3\r\n"\'=HYPERLINK(""x"")",1\r\n');
    expect(toCsv([])).toBe("");
  });
  it("rolling series fills missing days with unknown, not zero", () => {
    const s = rollingSeries([{ day: "2026-12-10", answers: 4, mentions: 1, citations: 2 }, { day: "2026-12-08", answers: 2, mentions: 2, citations: 0 }], 5);
    expect(s.map((d) => d.day)).toEqual(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(s[2]).toMatchObject({ answers: 2, mentionRate: 1, citationRate: 0 }); expect(s[3]).toMatchObject({ answers: 0, mentionRate: null }); expect(s[4]!.citationRate).toBe(0.5);
    expect(rollingSeries([])).toEqual([]);
  });
});
