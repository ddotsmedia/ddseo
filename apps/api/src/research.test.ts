import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import type { ProviderResult, AiVolume } from "@ddseo/providers";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: prompt research (GSC conversational queries + AI keyword volume)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let calls: string[][] = [];
  let result: Partial<ProviderResult<AiVolume[]>> = {};
  let app: Awaited<ReturnType<typeof createApp>>, off: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpOff: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    const base = { queue: q, collectQueue: q, rankQueue: q, aiQueue: q };
    app = await createApp(pool, { ...base, aiVolume: async (kw) => { calls.push(kw); return { data: null, status: "ok", infoClass: "estimated", source: "dataforseo", endpoint: "ai_keyword_volume", method: "provider_labs", methodology: "modelled", observedAt: new Date(), costUnits: 1, costUsd: 0.02, chargeRef: "t-" + randomUUID(), ...result } as ProviderResult<AiVolume[]>; } });
    off = await createApp(pool, { ...base, aiVolume: null });
    await app.init(); await off.init(); http = request(app.getHttpServer()); httpOff = request(off.getHttpServer());
    A = await mk("pr-a"); B = await mk("pr-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Research A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Research B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "r", rootUrl: "https://research-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await off.close(); await pool.end(); });

  it("conversational queries come from Search Console only; short keyword queries are excluded; null when no data", async () => {
    expect((await http.get(`/api/projects/${proj}/prompt-research`).set(as(A, orgA))).body.conversational.rows).toBeNull();
    await withTenant(orgA, async (db) => {
      for (const [q, imp, clk] of [["how to choose a crm", 900, 12], ["crm dubai", 5000, 80], ["كيف أختار نظام crm", 300, 4], ["best crm for small teams", 200, 9]] as const)
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page',$3,'connected','gsc','connector_api',now(),'ok',$4)", [orgA, proj, `${q}::/p`, JSON.stringify({ query: q, page: "/p", impressions: imp, clicks: clk })]);
    }, pool);
    const r = (await http.get(`/api/projects/${proj}/prompt-research`).set(as(A, orgA))).body;
    expect(r.conversational.rows.map((x: { query: string }) => x.query)).toEqual(["how to choose a crm", "كيف أختار نظام crm", "best crm for small teams"]);
    expect(r.conversational).toMatchObject({ infoClass: "observed" });
    expect(r.aiVolume).toMatchObject({ infoClass: "estimated", available: true, rows: null });
  });

  it("AI volume: 503 without credentials; estimated observations with methodology; unknown stays null; failures store no value; budget settled; tenant isolation", async () => {
    expect((await httpOff.post(`/api/projects/${proj}/prompt-research/volumes`).set(as(A, orgA))).status).toBe(503);
    expect((await httpOff.get(`/api/projects/${proj}/prompt-research`).set(as(A, orgA))).body.aiVolume.available).toBe(false);
    result = { status: "ok", data: [{ keyword: "how to choose a crm", aiSearchVolume: 1500 }, { keyword: "best crm for small teams", aiSearchVolume: null }, { keyword: "كيف أختار نظام crm", aiSearchVolume: 90 }] };
    const none = await http.post(`/api/projects/${proj}/prompt-research/volumes`).set(as(A, orgA));
    expect(none.status).toBe(429); expect(none.body.message).toMatch(/budget/); expect(calls).toHaveLength(0);   // no budget set = nothing may be spent
    const month = new Date().toISOString().slice(0, 7) + "-01";
    await withTenant(orgA, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [orgA, month]), pool);
    const r = await http.post(`/api/projects/${proj}/prompt-research/volumes`).set(as(A, orgA));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "ok", stored: 2 });
    expect(calls[0]).toContain("how to choose a crm");
    const g = (await http.get(`/api/projects/${proj}/prompt-research`).set(as(A, orgA))).body.aiVolume.rows;
    expect(g.map((x: { keyword: string; aiSearchVolume: number }) => [x.keyword, x.aiSearchVolume])).toEqual([["how to choose a crm", 1500], ["كيف أختار نظام crm", 90]]);
    const ob = (await withTenant(orgA, (db) => db.query("SELECT info_class, methodology, status FROM observations WHERE project_id = $1 AND subject_type = 'ai_keyword_volume'", [proj]), pool)).rows;
    expect(ob.every((o) => o.info_class === "estimated" && o.methodology)).toBe(true);
    expect((await withTenant(orgA, (db) => db.query("SELECT count(*)::int n FROM usage_ledger WHERE provider = 'dataforseo' AND unit = 'ai_keyword_volume'"), pool)).rows[0].n).toBe(1);
    result = { status: "failed", data: null, costUsd: 0 };
    await http.post(`/api/projects/${proj}/prompt-research/volumes`).set(as(A, orgA));
    const bad = (await withTenant(orgA, (db) => db.query("SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'ai_keyword_volume' AND status = 'failed'", [proj]), pool)).rows;
    expect(bad).toHaveLength(1); expect(bad[0].value).toBeNull();
    expect((await http.get(`/api/projects/${proj}/prompt-research`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/prompt-research/volumes`).set(as(B, orgB))).status).toBe(404);
  });
});
