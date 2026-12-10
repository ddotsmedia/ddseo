import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { openTokens } from "@ddseo/providers";
import { createApp } from "./app.js";
import type { CollectJobData } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", KEY = Buffer.alloc(32, 5);

d("api: Clarity connector (token stored encrypted, collect once a day, behaviour read)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: CollectJobData[] = [];
  const fetchSpy: string[] = [];
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue(j) { jobs.push(j); } }, google: { cfg: null, fetchFn: (async (u: string) => { fetchSpy.push(u); return new Response("{}"); }) as unknown as typeof fetch, key: () => KEY } });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("cl-a"); B = await mk("cl-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Clarity A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Clarity B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "c", rootUrl: "https://clarity-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("rejects bad tokens, stores a good one encrypted, never returns it, and isolates tenants", async () => {
    expect((await http.post(`/api/projects/${proj}/connectors/clarity`).set(as(A, orgA)).send({ token: "short" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/connectors/clarity`).set(as(B, orgB)).send({ token: "x".repeat(40) })).status).toBe(404);
    const r = await http.post(`/api/projects/${proj}/connectors/clarity`).set(as(A, orgA)).send({ token: "clarity-token-" + "a".repeat(30) });
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).not.toContain("clarity-token");
    const row = (await withTenant(orgA, (db) => db.query("SELECT token_ciphertext FROM connectors WHERE id = $1", [r.body.id]), pool)).rows[0];
    expect(row.token_ciphertext.toString("latin1")).not.toContain("clarity-token");
    expect(openTokens(row.token_ciphertext, KEY, r.body.id).accessToken).toMatch(/^clarity-token-/);
    const list = (await http.get(`/api/projects/${proj}/connectors`).set(as(A, orgA))).body;
    expect(JSON.stringify(list)).not.toContain("clarity-token");
    expect((await http.get(`/api/projects/${proj}/behaviour`).set(as(B, orgB))).status).toBe(404);
  });

  it("collect queues once; a refresh within a day is refused; behaviour is null until data exists", async () => {
    const id = (await http.get(`/api/projects/${proj}/connectors`).set(as(A, orgA))).body.find((c: { provider: string }) => c.provider === "clarity").id;
    expect((await http.get(`/api/projects/${proj}/behaviour`).set(as(A, orgA))).body.pages).toBeNull();
    expect((await http.post(`/api/connectors/${id}/collect`).set(as(A, orgA))).status).toBe(202);
    expect(jobs.at(-1)).toMatchObject({ orgId: orgA, connectorId: id });
    await withTenant(orgA, (db) => db.query("UPDATE connectors SET last_ok_at = now() WHERE id = $1", [id]), pool);
    const again = await http.post(`/api/connectors/${id}/collect`).set(as(A, orgA));
    expect(again.status).toBe(400); expect(again.body.message).toMatch(/tomorrow/);
    // observations -> ranked by rage clicks; missing metrics stay null
    await withTenant(orgA, async (db) => {
      for (const [u, v] of [["https://clarity-a.test/", { url: "https://clarity-a.test/", rageClickPct: 1, deadClickPct: 2, sessions: 50 }], ["https://clarity-a.test/p", { url: "https://clarity-a.test/p", rageClickPct: 9, deadClickPct: null, sessions: 20 }]] as const)
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'clarity_page',$3,'connected','clarity','connector_api',now(),'ok',$4)", [orgA, proj, u, JSON.stringify(v)]);
    }, pool);
    const b = (await http.get(`/api/projects/${proj}/behaviour`).set(as(A, orgA))).body;
    expect(b.pages.map((p: { url: string }) => p.url)).toEqual(["https://clarity-a.test/p", "https://clarity-a.test/"]);
    expect(b.pages[0].deadClickPct).toBeNull();
    // revoking a Clarity connector never calls Google
    expect((await http.delete(`/api/connectors/${id}`).set(as(A, orgA))).status).toBe(200);
    expect(fetchSpy).toHaveLength(0);
  });
});
