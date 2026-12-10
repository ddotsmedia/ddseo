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

import { coverageMatrix, parseBrief, parseTitleMeta, parseUpgrades } from "./aiactions.js";
describe("S7 content actions", () => {
  it("brief: questions must come from People Also Ask and mustCover from the shared terms; empty outlines are rejected", () => {
    const b = parseBrief(JSON.stringify({ title: "CRM pricing explained", audience: "Small teams", outline: [{ heading: "Plans", points: ["a", "b"] }, { heading: "" }], questions: ["How much is a CRM?", "Invented question?"], mustCover: ["pricing", "blockchain"] }), { paa: ["How much is a CRM?"], sharedTerms: ["pricing", "startups"] });
    expect(b.questions).toEqual(["How much is a CRM?"]); expect(b.mustCover).toEqual(["pricing"]); expect(b.outline).toHaveLength(1);
    expect(() => parseBrief(JSON.stringify({ title: "t", outline: [] }), { paa: [], sharedTerms: [] })).toThrow();
  });
  it("title/meta: five options max, lengths checked in code, duplicates and off-topic options dropped", () => {
    const t = (n: number, c = "x") => `CRM pricing ${c.repeat(Math.max(0, n - 12))}`.slice(0, n);
    const d = (n: number) => ("CRM pricing guide for small teams " + "y".repeat(100)).slice(0, n);
    const opts = [{ title: t(45, "a"), description: d(120) }, { title: t(45, "a"), description: d(120) }, { title: t(10), description: d(120) }, { title: t(70), description: d(120) }, { title: t(50, "b"), description: d(60) }, { title: "Totally unrelated words about gardening here", description: "Gardening tips and tricks for the spring season, written for everyone who likes flowers a lot." }, { title: t(40, "c"), description: d(155) }];
    const r = parseTitleMeta(JSON.stringify(opts), "crm pricing");
    expect(r.map((x) => x.title.length)).toEqual([45, 40]);
    expect(r.every((x) => x.title.length >= 30 && x.title.length <= 60 && x.description.length >= 70 && x.description.length <= 155)).toBe(true);
  });
  it("upgrades only add terms from the missing list; coverage matrix is computed from headings", () => {
    expect(parseUpgrades(JSON.stringify([{ section: "Pricing table", reason: "Peers show one", addTerms: ["pricing", "crypto"] }, { section: "", reason: "x" }]), ["pricing", "startups"])).toEqual([{ section: "Pricing table", reason: "Peers show one", addTerms: ["pricing"] }]);
    const m = coverageMatrix([{ url: "own", headings: ["Intro", "Plans overview"] }, { url: "a", headings: ["Pricing plans", "Reviews"] }, { url: "b", headings: ["Plans compared", "Reviews and ratings"] }]);
    expect(m.rows.map((r) => [r.term, r.covered])).toEqual([["plans", [true, true, true]], ["reviews", [false, true, true]]]);
  });
});
