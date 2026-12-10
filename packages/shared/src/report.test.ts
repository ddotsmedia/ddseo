import { describe, it, expect } from "vitest";
import { buildJourney, buildReport, templateSummary, claimIsGrounded, llmSummary, allMetrics, type MonthInput } from "./report.js";

const empty: MonthInput = { month: "2026-11", technical: { pagesCrawled: null, criticalPages: null, highPages: null, mediumPages: null, indexabilityBlockers: null }, search: { clicks: null, clicksPrev: null, impressions: null, impressionsPrev: null, keywordsTop10: null, keywordsTracked: null }, ai: { mentionRate: null, mentionRatePrev: null, answers: null, aiReadinessFailing: null, citationRate: null, promptsTracked: null, conversationalQueries: null }, content: { mainTextMissing: null, summaryMissing: null, questionHeadingsMissing: null, schemaInvalid: null, authorMissing: null, orgSchemaMissing: null, brandFacts: null }, traffic: { sessions: null, aiSessions: null, keyEvents: null, aiKeyEvents: null, revenue: null, aiRevenue: null }, delivery: { actionsCreated: null, actionsVerified: null, actionsOpen: null } };
const full: MonthInput = { ...empty, technical: { pagesCrawled: 200, criticalPages: 0, highPages: 12, mediumPages: 77, indexabilityBlockers: 3 }, search: { clicks: 1200, clicksPrev: 1000, impressions: 40000, impressionsPrev: 40000, keywordsTop10: 8, keywordsTracked: 20 }, ai: { mentionRate: 0.25, mentionRatePrev: 0.2, answers: 40, aiReadinessFailing: 2, citationRate: 0.1, promptsTracked: 12, conversationalQueries: 30 }, content: { mainTextMissing: 14, summaryMissing: 6, questionHeadingsMissing: 6, schemaInvalid: 0, authorMissing: 6, orgSchemaMissing: 1, brandFacts: 8 }, traffic: { sessions: 5000, aiSessions: 90, keyEvents: 30, aiKeyEvents: 4, revenue: 1500.5, aiRevenue: 120 }, delivery: { actionsCreated: 6, actionsVerified: 3, actionsOpen: 9 } };

describe("five-pillar report", () => {
  it("has the five plan §2G pillars in order, with work delivered as a separate section; no data stays null (a real zero stays zero)", () => {
    const e = buildReport(empty), f = buildReport(full);
    expect(e.pillars.map((p) => p.key)).toEqual(["win_search", "map_prompts", "answer_clearly", "prove_expertise", "earn_mentions"]);
    expect(e.pillars.map((p) => p.title)).toEqual(["Win search", "Map prompts", "Answer clearly", "Prove expertise", "Earn mentions"]);
    expect(e.delivery.key).toBe("delivery");
    expect(allMetrics(e).filter((m) => !m.id.startsWith("delivery.")).every((m) => m.value === null)).toBe(true);
    expect(new Set(allMetrics(f).map((m) => m.id)).size).toBe(allMetrics(f).length);       // metric ids are unique
    expect(allMetrics(f).find((m) => m.id === "tech.critical_pages")!.value).toBe(0);
    expect(allMetrics(f).find((m) => m.id === "answer.schema_invalid")!.value).toBe(0);
  });
  it("template summary compares with last month, states missing data as unknown, and every claim names metrics", () => {
    const s = templateSummary(buildReport(full));
    expect(s.claims.find((c) => c.metricIds[0] === "search.clicks")!.text).toMatch(/1200, up from 1000 last month \(\+20%\)/);
    expect(s.claims.find((c) => c.metricIds[0] === "ai.mention_rate")!.text).toContain("25%");
    expect(s.claims.every((c) => c.metricIds.length > 0)).toBe(true);
    const none = templateSummary(buildReport(empty));
    expect(none.claims).toHaveLength(1);
    expect(none.claims[0]!.text).toMatch(/unknown, not zero/);
  });
  it("grounding accepts traceable numbers and rejects invented ones", () => {
    const r = buildReport(full);
    expect(claimIsGrounded(r, { text: "Clicks rose 20% to 1,200 from 1,000.", metricIds: ["search.clicks"] })).toBe(true);
    expect(claimIsGrounded(r, { text: "Clicks rose to 1,500.", metricIds: ["search.clicks"] })).toBe(false);
    expect(claimIsGrounded(r, { text: "Clicks rose to 1200.", metricIds: ["nope"] })).toBe(false);
    expect(claimIsGrounded(r, { text: "Clicks went up.", metricIds: [] })).toBe(false);
    expect(claimIsGrounded(r, { text: "AI mentions are at 25%, from 20%.", metricIds: ["ai.mention_rate"] })).toBe(true);
  });
  it("LLM summary: ungrounded claims are dropped; bad output or too few grounded claims fall back to the template", async () => {
    const r = buildReport(full);
    const good = JSON.stringify([{ text: "Search clicks rose to 1200 from 1000.", metricIds: ["search.clicks"] }, { text: "Sessions were 5000.", metricIds: ["traffic.sessions"] }, { text: "Revenue tripled to 999.", metricIds: ["traffic.sessions"] }]);
    const s = await llmSummary(r, async () => `Here you go: ${good}`, "haiku");
    expect(s).toMatchObject({ generatedBy: "llm", model: "haiku", dropped: 1, infoClass: "generated" });
    expect(s.claims).toHaveLength(2);
    expect((await llmSummary(r, async () => "not json", "haiku")).generatedBy).toBe("template");
    expect((await llmSummary(r, async () => { throw new Error("down"); }, "haiku")).generatedBy).toBe("template");
    expect((await llmSummary(r, async () => JSON.stringify([{ text: "Clicks are 9999.", metricIds: ["search.clicks"] }]), "haiku")).generatedBy).toBe("template");
  });

  it("journey has four stages, every metric exists, and there is no combined score", () => {
    const j = buildJourney(buildReport(full));
    expect(j.map((x) => x.key)).toEqual(["found", "cited", "visited", "chosen"]);
    expect(j.every((x) => x.metrics.every((m) => m && m.source))).toBe(true);
    expect(JSON.stringify(j)).not.toMatch(/score/i);
    expect(j[3]!.metrics.find((m) => m.id === "traffic.revenue")!.value).toBe(1500.5);
    expect(buildJourney(buildReport(empty)).flatMap((x) => x.metrics).every((m) => m.value === null)).toBe(true);
  });
});
