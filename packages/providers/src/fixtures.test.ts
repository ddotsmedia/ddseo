import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DataForSeoSerp } from "./dataforseo.js";
import { labsQuestions, trendsExplore } from "./dataforseo-labs.js";

const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), "utf8");
const serve = (name: string) => (async () => new Response(fx(name), { status: 200 })) as unknown as typeof fetch;
const auth = { login: "l", password: "p" };
const q = { keyword: "seo dubai", locationCode: 2784, languageCode: "en", device: "desktop" as const, depth: 10 };

describe("recorded DataForSEO fixtures", () => {
  it("SERP keeps AI Overview / PAA / snippet as feature items with their sources", async () => {
    const r = await new DataForSeoSerp(auth, serve("serp-features")).fetch(q, "live");
    expect(r.status).toBe("ok");
    const types = r.data!.map((i) => i.type);
    expect(types).toEqual(["ai_overview", "featured_snippet", "people_also_ask", "people_also_ask", "organic", "paid"]);
    expect(r.data![0]!.sources!.map((s) => s.domain)).toEqual(["a.test", "other.test"]);
    expect(r.data![2]).toMatchObject({ title: "How much does SEO cost in Dubai?", sources: [{ url: "https://a.test/pricing", domain: "a.test" }] });
  });
  it("Labs questions keeps only questions (EN and AR); missing volume is null not 0; class estimated with methodology", async () => {
    const r = await labsQuestions(serve("labs-questions"), auth, { seed: "seo", locationCode: 2784, languageCode: "en" });
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated", costUsd: 0.011 });
    expect(r.methodology).toMatch(/estimate/);
    expect(r.data).toEqual([
      { question: "how much does seo cost in dubai", searchVolume: 320 }, { question: "what is technical seo", searchVolume: null },
      { question: "why is my site not indexed", searchVolume: 90 }, { question: "ما هو السيو", searchVolume: 210 }]);
  });
  it("Trends keeps gaps as null and is estimated", async () => {
    const r = await trendsExplore(serve("trends"), auth, { keyword: "seo dubai", locationCode: 2784, languageCode: "en", dateFrom: "2026-09-01", dateTo: "2026-09-30" });
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated" });
    expect(r.data!.map((p) => p.value)).toEqual([40, 55, null, 70]);
  });
  it("auth failure / empty result are refused / no_data", async () => {
    expect((await labsQuestions((async () => new Response("{}", { status: 401 })) as unknown as typeof fetch, auth, { seed: "x", locationCode: 1, languageCode: "en" })).status).toBe("refused");
    const empty = (async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.01, result: [{ items: [] }] }] }), { status: 200 })) as unknown as typeof fetch;
    expect((await trendsExplore(empty, auth, { keyword: "x", locationCode: 1, languageCode: "en", dateFrom: "a", dateTo: "b" })).status).toBe("no_data");
  });
});

import { DataForSeoAi } from "./dataforseo-ai.js";
describe("AI answer fixtures", () => {
  const ai = (name: string) => new DataForSeoAi(auth, serve(name));
  it("interface answer: text, deduped citations, method ai_interface", async () => {
    const r = await ai("llm-scraper").fetch({ prompt: "best seo agency dubai", surface: "chatgpt", method: "ai_interface", languageCode: "en" });
    expect(r).toMatchObject({ status: "ok", method: "ai_interface", infoClass: "observed", costUsd: 0.0012 });
    expect(r.data!.citations.map((c) => c.domain)).toEqual(["ddots.ae", "rival.test"]);
    expect(r.data!.text).toContain("Ddotsmedia");
  });
  it("model_api answer is a separate method with its own methodology", async () => {
    const r = await ai("llm-responses").fetch({ prompt: "best seo agency dubai", surface: "claude", method: "ai_model_api", languageCode: "en" });
    expect(r).toMatchObject({ status: "ok", method: "ai_model_api", endpoint: "llm_responses" });
    expect(r.data).toMatchObject({ model: "claude-sonnet-4", text: "Rival Co is a popular choice.", citations: [{ domain: "rival.test" }] });
    expect(r.methodology).not.toMatch(/Scraper/);
  });
  it("unsupported surface is unavailable; 401 refused; empty is no_data", async () => {
    expect((await ai("llm-scraper").fetch({ prompt: "x", surface: "copilot" as never, method: "ai_interface", languageCode: "en" })).status).toBe("unavailable");
    expect((await new DataForSeoAi(auth, (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch).fetch({ prompt: "x", surface: "chatgpt", method: "ai_interface", languageCode: "en" })).status).toBe("refused");
    const empty = (async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.001, result: [{ items: [] }] }] }), { status: 200 })) as unknown as typeof fetch;
    expect((await new DataForSeoAi(auth, empty).fetch({ prompt: "x", surface: "chatgpt", method: "ai_interface", languageCode: "en" })).status).toBe("no_data");
  });
});

import { kgSearch, wikidataSearch } from "./knowledge.js";
describe("entity and AI Mode fixtures", () => {
  it("Knowledge Graph and Wikidata presence parse; empty is no_data; no key is refused", async () => {
    const kg = await kgSearch(serve("kg"), "k", "Ddotsmedia");
    expect(kg).toMatchObject({ status: "ok", data: [{ id: "/g/11abc", name: "Ddotsmedia", url: "https://ddots.ae" }] });
    expect((await kgSearch(serve("kg"), "", "x")).status).toBe("refused");
    expect((await kgSearch((async () => new Response("{}", { status: 200 })) as unknown as typeof fetch, "k", "x")).status).toBe("no_data");
    expect(await wikidataSearch(serve("wikidata"), "Ddotsmedia")).toMatchObject({ status: "ok", data: [{ id: "Q123456", description: "digital agency in Dubai" }] });
  });
  it("Google AI Mode answer is a separate surface with citations", async () => {
    const r = await new DataForSeoAi(auth, serve("ai-mode")).fetch({ prompt: "seo dubai", surface: "google_ai_mode", method: "ai_interface", languageCode: "en", locationCode: 2784 });
    expect(r).toMatchObject({ status: "ok", method: "ai_interface" });
    expect(r.data!.citations.map((c) => c.domain)).toEqual(["ddots.ae", "rival.test"]);
  });
});
