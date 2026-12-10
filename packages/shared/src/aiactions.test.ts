import { describe, it, expect } from "vitest";
import { parseLongTail, parseAngles } from "./aiactions.js";

describe("AI actions validation", () => {
  it("long-tail: drops known keywords, duplicates, volume-like numbers, caps sizes; tolerates prose around the JSON", () => {
    const raw = `Sure! ${JSON.stringify([
      { theme: "Pricing", ideas: ["Cheap CRM for startups", "crm pricing guide", "best crm 50000 searches", "cheap crm for startups", "crm for 2026 teams"] },
      { theme: "", ideas: ["no theme"] }, { theme: "Empty", ideas: [] },
      { theme: "Local", ideas: Array.from({ length: 12 }, (_, i) => `crm in city ${String.fromCharCode(97 + i)}`) },
    ])} Hope this helps.`;
    const g = parseLongTail(raw, ["CRM pricing guide"]);
    expect(g.map((x) => x.theme)).toEqual(["Pricing", "Local"]);
    expect(g[0]!.ideas).toEqual(["Cheap CRM for startups", "crm for 2026 teams"]);
    expect(g[1]!.ideas).toHaveLength(8);
    expect(() => parseLongTail("nope", [])).toThrow();
  });
  it("angles: coverage is computed from valid ranks only (all / none / some)", () => {
    const items = [1, 2, 3].map((rank) => ({ rank, url: `https://x.test/${rank}` }));
    const a = parseAngles(JSON.stringify([
      { angle: "Price guide", coveredByRanks: [1, 2, 3, 99] }, { angle: "Local list", coveredByRanks: [] }, { angle: "How-to", coveredByRanks: [2, "3", 2, 50] }, { angle: "" },
    ]), items);
    expect(a.map((x) => [x.angle, x.coverage, x.covered, x.of])).toEqual([["Price guide", "all", 3, 3], ["Local list", "none", 0, 3], ["How-to", "some", 2, 3]]);
    expect(a[0]!.coveredByRanks).toEqual([1, 2, 3]);
  });
});

import { aggregatePerception, parsePerception } from "./aiactions.js";
describe("AI brand perception", () => {
  const answer = "Acme is a reliable CRM for small teams, though its pricing is steep. Many reviewers call Acme easy to set up.";
  it("keeps only descriptors copied verbatim from the answer and validates sentiment", () => {
    const p = parsePerception(`{"sentiment":"mixed","recommended":true,"descriptors":["reliable CRM for small teams","Easy   to set up","cheapest option","steep","fast support"]}`, answer);
    expect(p).toEqual({ sentiment: "mixed", recommended: true, descriptors: ["reliable CRM for small teams", "Easy to set up"] });
    expect(() => parsePerception(`{"sentiment":"amazing"}`, answer)).toThrow();
    expect(parsePerception(`{"sentiment":"neutral","recommended":"maybe"}`, answer).recommended).toBeNull();
  });
  it("aggregates sentiment and descriptor counts without a combined score", () => {
    const a = aggregatePerception([{ sentiment: "positive", recommended: true, descriptors: ["easy to set up"] }, { sentiment: "positive", recommended: null, descriptors: ["Easy to set up", "great value"] }, { sentiment: "negative", recommended: false, descriptors: [] }]);
    expect(a).toMatchObject({ answers: 3, sentiments: { positive: 2, negative: 1 }, recommended: 1, notRecommended: 1 });
    expect(a.topDescriptors[0]).toEqual({ phrase: "easy to set up", answers: 2 });
    expect(JSON.stringify(a)).not.toMatch(/score/i);
  });
});

import { conversationalReason } from "./aiactions.js";
describe("conversational query detection", () => {
  it("flags questions and long queries in English and Arabic; short keyword queries are not flagged", () => {
    expect(conversationalReason("how to choose a crm")).toBe("question_word");
    expect(conversationalReason("best crm for small teams")).toBe("question_word");
    expect(conversationalReason("كيف أختار نظام crm")).toBe("question_word");
    expect(conversationalReason("هل crm مناسب للمتاجر؟")).toBe("question_word");
    expect(conversationalReason("crm software for dubai real estate agents today")).toBe("long_query");
    expect(conversationalReason("crm dubai")).toBeNull();
    expect(conversationalReason("")).toBeNull();
  });
});
