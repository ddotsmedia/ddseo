import { describe, it, expect } from "vitest";
import { clarityLiveInsights, parseClarityInsights, ClarityError } from "./clarity.js";

export const CLARITY_FIXTURE = [
  { metricName: "Traffic", information: [{ Url: "https://x.test/", totalSessionCount: "120" }, { Url: "https://x.test/pricing", totalSessionCount: "80" }] },
  { metricName: "RageClickCount", information: [{ Url: "https://x.test/pricing", sessionsWithMetricPercentage: 12.5, subTotal: "10" }] },
  { metricName: "DeadClickCount", information: [{ Url: "https://x.test/", sessionsWithMetricPercentage: 3.1 }, { Url: "https://x.test/pricing", sessionsWithMetricPercentage: 20 }] },
  { metricName: "ScrollDepth", information: [{ Url: "https://x.test/", averageScrollDepth: 54.2 }] },
  { metricName: "EngagementTime", information: [{ Url: "https://x.test/", totalTime: "30", activeTime: "18" }] },
  { metricName: "SomethingNew", information: [{ Url: "https://x.test/", foo: 1 }] },
];
const fakeFetch = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("clarity provider (fixtures)", () => {
  it("normalises per URL; metrics Clarity did not report are null, never 0", () => {
    const rows = parseClarityInsights(CLARITY_FIXTURE);
    const home = rows.find((r) => r.url === "https://x.test/")!, pricing = rows.find((r) => r.url.endsWith("/pricing"))!;
    expect(home).toMatchObject({ sessions: 120, deadClickPct: 3.1, rageClickPct: null, avgScrollDepth: 54.2, activeSeconds: 18 });
    expect(pricing).toMatchObject({ sessions: 80, rageClickPct: 12.5, deadClickPct: 20, avgScrollDepth: null });
  });
  it("maps HTTP failures to typed errors and sends the token as a bearer header", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const f = (async (u: string, init: RequestInit) => { seen = { url: u, auth: new Headers(init.headers).get("authorization") }; return new Response(JSON.stringify(CLARITY_FIXTURE)); }) as unknown as typeof fetch;
    expect((await clarityLiveInsights("tok", { numOfDays: 2 }, f)).length).toBe(2);
    expect(seen!.auth).toBe("Bearer tok"); expect(seen!.url).toContain("numOfDays=2"); expect(seen!.url).toContain("dimension1=URL");
    await expect(clarityLiveInsights("t", {}, fakeFetch(401, {}))).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(clarityLiveInsights("t", {}, fakeFetch(429, {}))).rejects.toMatchObject({ reason: "rate_limited" });
    await expect(clarityLiveInsights("t", {}, fakeFetch(500, {}))).rejects.toBeInstanceOf(ClarityError);
    await expect(clarityLiveInsights("t", {}, fakeFetch(200, { not: "array" }))).rejects.toMatchObject({ reason: "bad_response" });
  });
});
