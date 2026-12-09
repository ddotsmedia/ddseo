import { describe, it, expect } from "vitest";
import { urlInspect, buildAuthUrl, exchangeCode, refreshTokens, revokeToken, gscSearchAnalytics, ga4RunReport, GoogleAuthError, GoogleApiError, googleConfigFromEnv, type GoogleConfig } from "./google.js";

const cfg: GoogleConfig = { clientId: "cid", clientSecret: "sec", redirectUri: "https://app.example/cb" };
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("google oauth", () => {
  it("builds an offline-consent URL with only the requested read-only scopes", () => {
    const u = new URL(buildAuthUrl(cfg, { state: "S", services: ["gsc"] }));
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/webmasters.readonly");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("state")).toBe("S");
    expect(u.searchParams.get("client_secret")).toBeNull();
    const both = new URL(buildAuthUrl(cfg, { state: "S", services: ["gsc", "ga4"] }));
    expect(both.searchParams.get("scope")).toContain("analytics.readonly");
  });

  it("exchanges a code for tokens with an absolute expiry", async () => {
    const t = await exchangeCode(cfg, "code", json(200, { access_token: "a", refresh_token: "r", expires_in: 3600, scope: "s1 s2" }) as never, new Date("2026-12-10T00:00:00Z"));
    expect(t).toEqual({ accessToken: "a", refreshToken: "r", expiresAt: "2026-12-10T01:00:00.000Z", scopes: ["s1", "s2"] });
  });

  it("maps invalid_grant to a reconnect error and other failures to an API error", async () => {
    await expect(exchangeCode(cfg, "x", json(400, { error: "invalid_grant" }) as never)).rejects.toBeInstanceOf(GoogleAuthError);
    await expect(exchangeCode(cfg, "x", json(500, { error: "backend" }) as never)).rejects.toBeInstanceOf(GoogleApiError);
  });

  it("refresh keeps the stored refresh token when Google does not return a new one", async () => {
    const cur = { accessToken: "old", refreshToken: "keep", expiresAt: "2026-12-09T00:00:00Z", scopes: ["s"] };
    const t = await refreshTokens(cfg, cur, json(200, { access_token: "new", expires_in: 100 }) as never, new Date("2026-12-10T00:00:00Z"));
    expect(t.accessToken).toBe("new");
    expect(t.refreshToken).toBe("keep");
    await expect(refreshTokens(cfg, { ...cur, refreshToken: null })).rejects.toBeInstanceOf(GoogleAuthError);
  });

  it("revoke returns true only when Google confirms", async () => {
    expect(await revokeToken("t", json(200, {}) as never)).toBe(true);
    expect(await revokeToken("t", json(400, { error: "invalid_token" }) as never)).toBe(false);
    expect(await revokeToken("t", (async () => { throw new Error("offline"); }) as never)).toBe(false);
  });

  it("config is null unless all three env vars are set", () => {
    expect(googleConfigFromEnv({ GOOGLE_CLIENT_ID: "a" } as NodeJS.ProcessEnv)).toBeNull();
    expect(googleConfigFromEnv({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_REDIRECT_URI: "c" } as NodeJS.ProcessEnv)).toEqual({ clientId: "a", clientSecret: "b", redirectUri: "c" });
  });
});

describe("google data APIs", () => {
  it("GSC returns rows, and an empty result is an empty list (no_data), never invented zeros", async () => {
    let sent: { url: string; init?: RequestInit } | undefined;
    const f = (async (url: string, init?: RequestInit) => { sent = { url, init }; return new Response(JSON.stringify({ rows: [{ keys: ["2026-12-01"], clicks: 5, impressions: 100, ctr: 0.05, position: 7.2 }] }), { status: 200 }); }) as never;
    const rows = await gscSearchAnalytics("tok", "sc-domain:example.ae", { startDate: "2026-12-01", endDate: "2026-12-07", dimensions: ["date"] }, f);
    expect(rows[0]?.clicks).toBe(5);
    expect(sent?.url).toContain("sites/sc-domain%3Aexample.ae/searchAnalytics/query");
    expect((sent?.init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(await gscSearchAnalytics("tok", "s", { startDate: "a", endDate: "b", dimensions: ["date"] }, json(200, {}) as never)).toEqual([]);
  });

  it("maps 401/403 to auth errors and other statuses to API errors", async () => {
    await expect(gscSearchAnalytics("t", "s", { startDate: "a", endDate: "b", dimensions: ["date"] }, json(401, {}) as never)).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(ga4RunReport("t", "123", { startDate: "a", endDate: "b", dimensions: ["date"], metrics: ["sessions"] }, json(403, {}) as never)).rejects.toMatchObject({ reason: "forbidden" });
    await expect(ga4RunReport("t", "123", { startDate: "a", endDate: "b", dimensions: ["date"], metrics: ["sessions"] }, json(500, {}) as never)).rejects.toBeInstanceOf(GoogleApiError);
  });
});

describe("url inspection", () => {
  it("returns index status and Google's reason for one URL", async () => {
    let sent = "";
    const f = (async (u: string, init?: RequestInit) => { sent = `${u} ${String(init?.body)}`; return new Response(JSON.stringify({ inspectionResult: { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed", lastCrawlTime: "2026-12-08T10:00:00Z" } } }), { status: 200 }); }) as never;
    const r = await urlInspect("tok", "sc-domain:site.test", "https://site.test/a", f);
    expect(r?.coverageState).toBe("Crawled - currently not indexed");
    expect(sent).toContain("searchconsole.googleapis.com/v1/urlInspection/index:inspect");
    expect(sent).toContain("https://site.test/a");
  });
  it("returns null without a result, and passes quota errors up", async () => {
    expect(await urlInspect("t", "s", "https://s/x", json(200, {}) as never)).toBeNull();
    await expect(urlInspect("t", "s", "https://s/x", json(429, {}) as never)).rejects.toMatchObject({ status: 429 });
  });
});
