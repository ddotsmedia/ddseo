import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { GOOGLE_SCOPES } from "@ddseo/providers";
import { createApp } from "./app.js";
import type { TaskJobData } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: Merchant feed sync (queued; needs the Merchant scope)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: TaskJobData[] = [];
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, taskQueue: { async enqueue(j) { jobs.push(j); } } });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("mc-a"); B = await mk("mc-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Merch A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Merch B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "m", rootUrl: "https://merch-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("needs a valid id and a Google connection that granted the Merchant scope; then queues once an hour", async () => {
    expect((await http.post(`/api/projects/${proj}/merchant/sync`).set(as(A, orgA)).send({ merchantId: "abc" })).body.message).toMatch(/digits/);
    const none = await http.post(`/api/projects/${proj}/merchant/sync`).set(as(A, orgA)).send({ merchantId: "123456" });
    expect(none.status).toBe(400); expect(none.body.message).toMatch(/Merchant Center access/);
    await withTenant(orgA, (db) => db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'google',$3,'connected')", [orgA, proj, [GOOGLE_SCOPES.gsc]]), pool);
    expect((await http.post(`/api/projects/${proj}/merchant/sync`).set(as(A, orgA)).send({ merchantId: "123456" })).status).toBe(400);   // GSC-only grant is not enough
    await withTenant(orgA, (db) => db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'google',$3,'connected')", [orgA, proj, [GOOGLE_SCOPES.gsc, GOOGLE_SCOPES.merchant]]), pool);
    const ok = await http.post(`/api/projects/${proj}/merchant/sync`).set(as(A, orgA)).send({ merchantId: "123456" });
    expect(ok.status).toBe(201); expect(jobs[0]).toMatchObject({ kind: "merchant_sync", params: { merchantId: "123456" } });
    expect((await http.get(`/api/projects/${proj}/merchant`).set(as(A, orgA))).body.status).toBeNull();
    await withTenant(orgA, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'merchant_status','123456','connected','google-merchant','connector_api',now(),'ok',$3)", [orgA, proj, JSON.stringify({ products: 10, disapproved: 1, withIssues: 2, issues: [] })]), pool);
    expect((await http.get(`/api/projects/${proj}/merchant`).set(as(A, orgA))).body.status).toMatchObject({ state: "ok", products: 10, disapproved: 1 });
    expect((await http.post(`/api/projects/${proj}/merchant/sync`).set(as(A, orgA)).send({ merchantId: "123456" })).body.message).toMatch(/an hour/);
    expect((await http.get(`/api/projects/${proj}/merchant`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/merchant/sync`).set(as(B, orgB)).send({ merchantId: "123456" })).status).toBe(404);
  });
});
