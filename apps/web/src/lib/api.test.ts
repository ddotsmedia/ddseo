import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "better-auth.session_token", value: "x" }], get: () => undefined }),
  headers: async () => ({ get: () => "ddotsseo.com" }),
}));
// React's per-request cache, emulated: memoised by arguments until beforeEach clears it (one "request" per test).
const memos = vi.hoisted(() => [] as Map<string, unknown>[]);
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <A extends unknown[], R>(fn: (...a: A) => R) => { const m = new Map<string, unknown>(); memos.push(m); return (...a: A) => { const k = JSON.stringify(a); if (!m.has(k)) m.set(k, fn(...a)); return m.get(k) as R; }; } }));

import { apiGet, resolveCtx, API_TIMEOUT_MS } from "./api";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("apiGet / resolveCtx: a slow or dead API never freezes the shell", () => {
  beforeEach(() => { vi.restoreAllMocks(); memos.forEach((m) => m.clear()); });

  it("passes an abort signal (8 s cap) to every API call", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(json([]));
    await apiGet("/api/orgs");
    const init = f.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(API_TIMEOUT_MS).toBeLessThanOrEqual(8000);
  });

  it("a hung API (fetch aborts on the signal) degrades to 503 instead of hanging", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_u, init) => new Promise((_res, rej) => {
      (init!.signal as AbortSignal).addEventListener("abort", () => rej(new DOMException("timed out", "TimeoutError")));
    }));
    // The real signal is 8 s; here we only prove the rejection path is handled, by aborting a stand-in quickly.
    const real = AbortSignal.timeout;
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real.call(AbortSignal, 50));
    const t0 = Date.now();
    expect(await apiGet("/api/orgs")).toEqual({ ok: false, status: 503 });
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("HTTP errors map to ok:false with the status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ message: "no" }, 403));
    expect(await apiGet("/api/projects", "o")).toEqual({ ok: false, status: 403 });
  });

  it("resolveCtx: signed-in user without an org is flagged noWorkspace (not a dead page)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json([]));
    expect(await resolveCtx()).toEqual({ noWorkspace: true });
  });

  it("resolveCtx: a failing orgs call is NOT reported as 'no workspace'", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({}, 503));
    expect(await resolveCtx()).toEqual({});
  });

  it("resolveCtx: org + projects fixture resolves the first org and project", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => String(u).endsWith("/api/orgs") ? json([{ id: "o1", name: "Acme", role: "owner" }]) : json([{ id: "p1", name: "Site", root_url: "https://a.test", domain: "a.test", is_demo: false }]));
    expect(await resolveCtx()).toEqual({ org: "o1", project: "p1" });
  });
});

describe("circuit breaker", () => {
  beforeEach(() => { vi.restoreAllMocks(); memos.forEach((m) => m.clear()); });
  it("after one timeout in a render, later calls fail fast without waiting again", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new DOMException("t", "TimeoutError")).mockResolvedValue(json([]));
    expect((await apiGet("/api/a")).ok).toBe(false);
    expect(await apiGet("/api/b")).toEqual({ ok: false, status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
