import { describe, it, expect } from "vitest";
import { brandClarity, conceptGaps, correctionChecklist, type ClarityAnswer } from "./ai-search.js";
import type { BrandFacts } from "./geo.js";

const F: BrandFacts = { name: "Acme Dental", url: "https://acme.test", services: ["implants", "whitening"], locations: [], sameAs: [] };
const ans = (surface: string, text: string, model: string | null = "m1"): ClarityAnswer => ({ surface, model, answerText: text, citedDomains: ["rival.test"], observedAt: "2026-12-10T00:00:00Z" });

describe("concept gaps (C7b)", () => {
  it("no answers = no_data for every concept (not not_seen)", () => {
    const r = conceptGaps(F.services, [], F.name, ["rival.test"]);
    expect(r.infoClass).toBe("generated");
    expect(r.concepts.every((c) => c.status === "no_data")).toBe(true);
  });
  it("linked when a brand sentence names the concept; gap when only a competitor sentence does", () => {
    const answers = [ans("chatgpt", "Acme Dental offers implants in Dubai. Rival Clinic is known for whitening.")];
    const rows = conceptGaps(F.services, answers, F.name, ["Rival Clinic"]).concepts;
    expect(rows.find((c) => c.concept === "implants")).toMatchObject({ status: "linked", brandModels: ["chatgpt · m1"] });
    const w = rows.find((c) => c.concept === "whitening")!;
    expect(w.status).toBe("gap");
    expect(w.competitorsLinked).toEqual(["Rival Clinic"]);
    expect(w.evidence[0]!.sentence).toContain("whitening");
  });
  it("checklist: wrong fact, missing sameAs and a concept gap become actions with evidence, no score", () => {
    const answers = [ans("chatgpt", "Acme Dental offers implants from AED 300. Rival Clinic is known for whitening.")];
    const facts = { ...F, priceFrom: { amount: 500, currency: "AED" } };
    const clarity = brandClarity(facts, answers);
    const gaps = conceptGaps(facts.services, answers, facts.name, ["Rival Clinic"]).concepts;
    const acts = correctionChecklist({ facts, clarity, gaps, ownDomain: "acme.test" });
    expect(acts.some((a) => a.kind === "fix_on_site" && a.evidence[0]!.includes("chatgpt"))).toBe(true);
    expect(acts.some((a) => a.kind === "schema_sameas")).toBe(true);
    expect(acts.some((a) => a.kind === "earn_citation" && a.id === "earn-whitening")).toBe(true);
    expect(JSON.stringify(acts)).not.toMatch(/score/i);
  });
});
