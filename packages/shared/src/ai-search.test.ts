import { describe, it, expect } from "vitest";
import { crawlerVerdict, brandClarity, routineState, ROUTINE_ITEMS, type BrandFacts } from "./ai-search.js";

const F: BrandFacts = { name: "Acme Dental", url: "https://acme.example", services: ["teeth whitening", "implants"], locations: ["Dubai"], sameAs: [], priceFrom: { amount: 300, currency: "AED" } };

describe("crawlerVerdict", () => {
  it("training blocked but search allowed is a valid choice, not a failure", () => {
    const rows = [
      { bot: "GPTBot", access: "blocked" as const }, { bot: "ClaudeBot", access: "blocked" as const }, { bot: "Google-Extended", access: "blocked" as const }, { bot: "CCBot", access: "blocked" as const }, { bot: "Applebot-Extended", access: "blocked" as const },
      { bot: "OAI-SearchBot", access: "allowed" as const }, { bot: "PerplexityBot", access: "allowed" as const },
    ];
    const v = crawlerVerdict(rows);
    expect(v.training.verdict).toBe("all_blocked");
    expect(v.search.verdict).toBe("all_allowed");
    expect(v.search.checked).toBe(2);
  });
  it("missing robots evidence is no_data, never allowed or blocked", () => {
    const v = crawlerVerdict([{ bot: "GPTBot", access: "no_data" }, { bot: "OAI-SearchBot", access: "no_data" }]);
    expect(v.search.verdict).toBe("no_data");
    expect(v.training.verdict).toBe("no_data");
  });
  it("one blocked search bot makes the search group partly blocked and names it", () => {
    const v = crawlerVerdict([{ bot: "OAI-SearchBot", access: "allowed" }, { bot: "PerplexityBot", access: "blocked" }]);
    expect(v.search.verdict).toBe("partly_blocked");
    expect(v.search.blocked).toEqual(["PerplexityBot"]);
  });
});

describe("brandClarity", () => {
  it("per model: name, category, sources, fact flags; latest answer per model wins", () => {
    const out = brandClarity(F, [
      { surface: "chatgpt", model: "gpt-x", answerText: "Acme Dental offers teeth whitening from AED 250.", citedDomains: ["www.acme.example", "yelp.com"], observedAt: "2026-12-10T00:00:00Z" },
      { surface: "chatgpt", model: "gpt-x", answerText: "Acme Dental is a clinic in Dubai.", citedDomains: [], observedAt: "2026-12-01T00:00:00Z" },
      { surface: "claude", model: null, answerText: "Several clinics exist.", citedDomains: [], observedAt: "2026-12-09T00:00:00Z" },
    ]);
    expect(out.models).toHaveLength(2);
    const gpt = out.models.find((m) => m.surface === "chatgpt")!;
    expect(gpt.nameCorrect).toBe("yes");
    expect(gpt.categoryMatch).toBe("yes");
    expect(gpt.sources).toEqual(["acme.example", "yelp.com"]);
    expect(gpt.factFlags[0]?.reason).toBe("price_mismatch");
    const cl = out.models.find((m) => m.surface === "claude")!;
    expect(cl.nameCorrect).toBe("not_mentioned");
    expect(cl.categoryMatch).toBe("no_data");
  });
  it("no brand facts is no_data, not a wrong name", () => {
    const out = brandClarity(null, [{ surface: "gemini", model: null, answerText: "x", citedDomains: [], observedAt: "2026-12-10T00:00:00Z" }]);
    expect(out.models[0]!.nameCorrect).toBe("no_data");
  });
});

describe("routineState", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  it("auto-ticks only fresh observed evidence; manual marks are labelled marked; others open", () => {
    const st = routineState({ prompts_run: "2026-12-10T10:00:00Z", citations_checked: "2026-11-01T00:00:00Z" }, { m_gsc: "2026-12-05T00:00:00Z" }, now);
    const by = Object.fromEntries(st.map((s) => [s.key, s.state]));
    expect(by.w_prompts).toBe("auto");
    expect(by.w_citations).toBe("open");
    expect(by.m_gsc).toBe("marked");
    expect(by.q_links).toBe("open");
    expect(st).toHaveLength(ROUTINE_ITEMS.length);
  });
});
