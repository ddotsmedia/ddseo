import { describe, it, expect } from "vitest";
import { bestForPrompts, buildLlmsTxt, buildOrganizationJsonLd, checkAnswerAgainstFacts, citationGaps, citationSourceMap, journeyMatrix, journeyStage, sameAsIssues, type BrandFacts } from "./geo.js";

const facts: BrandFacts = { name: "Ddotsmedia", url: "https://ddots.ae/", services: ["SEO", "Web design"], locations: ["Dubai", "Abu Dhabi"], phone: "+971 4 123 4567", priceFrom: { amount: 1500, currency: "AED" }, sameAs: ["https://www.linkedin.com/company/ddots", "https://x.com/ddots"] };

describe("prompt templates", () => {
  it("builds EN and AR 'best X for Y' prompts with the city", () => {
    expect(bestForPrompts({ category: "SEO agency", audience: "startups", city: "Dubai", lang: "en" })[0]).toBe("best SEO agency for startups");
    expect(bestForPrompts({ category: "SEO agency", audience: "startups", city: "Dubai", lang: "en" })[1]).toBe("top SEO agency companies for startups in Dubai");
    expect(bestForPrompts({ category: "وكالة سيو", audience: "الشركات الناشئة", city: "دبي", lang: "ar" })[1]).toBe("أفضل شركات وكالة سيو لـالشركات الناشئة في دبي");
    expect(bestForPrompts({ category: "x", audience: "y", lang: "en" }).every((p) => !p.includes("{"))).toBe(true);
  });
});
describe("citation map and gaps", () => {
  const answers = [{ prompt: "p1", citedDomains: ["https://www.reddit.com/a", "ddots.ae", "rival.test"] }, { prompt: "p2", citedDomains: ["rival.test", "x.github.io"] }, { prompt: "p3", citedDomains: [] }];
  it("groups by owner/competitor/registry type", () => {
    const m = citationSourceMap(answers, "ddots.ae", ["rival.test"]);
    expect(m.owned).toEqual([{ domain: "ddots.ae", answers: 1 }]);
    expect(m.competitor).toEqual([{ domain: "rival.test", answers: 2 }]);
    expect(m.ugc![0]!.domain).toBe("reddit.com");
    expect(m.docs![0]!.domain).toBe("x.github.io");
  });
  it("a gap is competitor cited without the own site; no citations is not a gap", () => {
    expect(citationGaps(answers, "ddots.ae", ["rival.test"])).toEqual([{ prompt: "p2", citedCompetitors: ["rival.test"] }]);
  });
});
describe("buyer journey", () => {
  it("classifies stages and reports unknown stages with zero denominators", () => {
    expect(journeyStage("seo pricing dubai")).toBe("decision");
    expect(journeyStage("best seo agency")).toBe("consideration");
    expect(journeyStage("what is seo")).toBe("awareness");
    const m = journeyMatrix([{ prompt: "best seo agency", mentionsBrand: true }, { prompt: "best seo agency", mentionsBrand: false }, { prompt: "what is seo", mentionsBrand: false }]);
    expect(m.consideration).toEqual({ prompts: 1, mentioned: 1, answers: 2 });
    expect(m.decision).toEqual({ prompts: 0, mentioned: 0, answers: 0 });
  });
});
describe("brand facts", () => {
  it("flags a wrong price and phone but accepts the right ones; flags are candidates", () => {
    expect(checkAnswerAgainstFacts("Ddotsmedia plans start from AED 900 per month.", facts)).toEqual([{ fact: "priceFrom", claim: "from AED 900", reason: "price_mismatch", expected: "AED 1500" }]);
    expect(checkAnswerAgainstFacts("Packages from AED 1,500. Call +971 4 123 4567.", facts)).toEqual([]);
    expect(checkAnswerAgainstFacts("Phone: 050 999 8888", facts)[0]).toMatchObject({ reason: "contact_mismatch" });
    expect(checkAnswerAgainstFacts("Their offices are located in Sharjah.", facts)[0]).toMatchObject({ reason: "location_unknown" });
    expect(checkAnswerAgainstFacts("Their offices are located in Dubai.", facts)).toEqual([]);
  });
  it("publishes only supplied fields as JSON-LD and an llms.txt draft; checks sameAs", () => {
    const j = buildOrganizationJsonLd(facts);
    expect(j["@type"]).toBe("LocalBusiness");
    expect(j.sameAs).toEqual(facts.sameAs);
    expect(buildOrganizationJsonLd({ ...facts, locations: [], phone: undefined, priceFrom: undefined, sameAs: [] })).not.toHaveProperty("telephone");
    expect(buildLlmsTxt(facts, [{ title: "SEO", url: "https://ddots.ae/seo" }])).toContain("- [SEO](https://ddots.ae/seo)");
    expect(sameAsIssues({ ...facts, sameAs: ["http://a.test/x", "https://ddots.ae/me", "https://x.com/ddots", "https://x.com/ddots"] })).toHaveLength(3);
  });
});
