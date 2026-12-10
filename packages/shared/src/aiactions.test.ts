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
