import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dataforseoKeywordIntel, sampleKeywordIntel } from "./dataforseo-keyword-intel.js";

const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), "utf8");
const serve = (name: string) => (async () => new Response(fx(name), { status: 200 })) as unknown as typeof fetch;
const intel = (name: string) => dataforseoKeywordIntel({ login: "l", password: "p" }, serve(name));
const q = { locationCode: 2784, languageCode: "en" };

describe("keyword intel provider (recorded fixtures)", () => {
  it("ideas: missing metrics are null, questions detected, trend ordered by month, class estimated", async () => {
    const r = await intel("labs-keyword-ideas").ideas({ ...q, seed: "seo" });
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated", costUsd: 0.0115 });
    expect(r.methodology).toMatch(/estimate/);
    const [a, , c, d] = r.data!;
    expect(a).toMatchObject({ keyword: "seo dubai", volume: 2400, kd: 38, intent: "commercial", cpc: 4.1, serpFeatures: ["people_also_ask", "local_pack"] });
    expect(a!.trend).toEqual([1800, 1900, 2000, 2100, 2600, 2900]);
    expect(c).toMatchObject({ volume: null, kd: null, cpc: null, kind: "question", trend: null });
    expect(d!.kind).toBe("question");
  });
  it("ranked: position + url + null volume kept", async () => {
    const r = await intel("labs-ranked-keywords").ranked({ ...q, domain: "https://www.a.test/" });
    expect(r.data!.map((x) => [x.keyword, x.position])).toEqual([["seo dubai", 4], ["seo agency dubai", 12], ["seo pricing", 2], ["تحسين محركات البحث", 7]]);
    expect(r.data![2]).toMatchObject({ volume: null, kd: null, url: "https://a.test/pricing" });
  });
  it("competitors: missing traffic is null", async () => {
    const r = await intel("labs-competitors").competitors({ ...q, domain: "a.test" });
    expect(r.data).toEqual([{ domain: "rival-one.test", sharedKeywords: 310, avgPosition: 14.2, estimatedTraffic: 5401 }, { domain: "rival-two.test", sharedKeywords: 120, avgPosition: 22.9, estimatedTraffic: null }]);
  });
  it("refused / empty", async () => {
    expect((await dataforseoKeywordIntel({ login: "l", password: "p" }, (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch).ideas({ ...q, seed: "x" })).status).toBe("refused");
    const empty = (async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.01, result: [{ items: [] }] }] }), { status: 200 })) as unknown as typeof fetch;
    expect((await dataforseoKeywordIntel({ login: "l", password: "p" }, empty).ranked({ ...q, domain: "x.test" })).status).toBe("no_data");
  });
  it("sample provider is flagged, free and deterministic", async () => {
    const s = sampleKeywordIntel();
    expect(s.sample).toBe(true);
    const a = await s.ranked({ ...q, domain: "a.test" }), b = await s.ranked({ ...q, domain: "a.test" });
    expect(a.data).toEqual(b.data);
    expect(a.costUsd).toBe(0);
    expect((await s.ideas({ ...q, seed: "my seed" })).data![0]!.keyword).toBe("my seed");
  });
});
