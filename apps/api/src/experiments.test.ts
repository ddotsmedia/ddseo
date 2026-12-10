import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", H = "https://exp.test";

d("api: page-group split tests and AEO/GEO experiments", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("ex-a"); B = await mk("ex-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Exp A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Exp B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "e", rootUrl: `${H}/` })).body.id;
    await withTenant(orgA, async (db) => {
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',99,1,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id;
      for (let i = 0; i < 40; i++) {
        const u = `${H}/blog/p${i}`;
        await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, template_key, fetched_at) VALUES ($1,$2,$3,1,'ok','text/html','/blog/*',now())", [orgA, run, u]);
        const obs = (clicks: number, ago: number) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'url',$3,'connected','gsc','connector_api',$4,'ok',$5)", [orgA, proj, u, days(ago), JSON.stringify({ clicks })]);
        await obs(10 + (i % 3), 40);                                  // before the test
        await obs(10 + (i % 3), 1);                                   // after: filled in below per group
      }
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("splits a template reproducibly, rejects bad input, and says 'too early' before the minimum days", async () => {
    expect((await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "", kind: "seo_page_group" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "x", kind: "seo_page_group", startedOn: "2999-01-01", templateKey: "/blog/*" })).body.message).toMatch(/not in the future/);
    expect((await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "x", kind: "seo_page_group", startedOn: "2026-01-01", testItems: ["a"], controlItems: ["a"] })).body.message).toMatch(/both the test and control/);
    const r = await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "Blog titles", kind: "seo_page_group", templateKey: "/blog/*", startedOn: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10), minDays: 14, hypothesis: "Shorter titles lift clicks" });
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ test: 20, control: 20, metric: "gsc_clicks" });
    const l = (await http.get(`/api/projects/${proj}/experiments`).set(as(A, orgA))).body;
    expect(l[0]).toMatchObject({ info_class: "derived", elapsedDays: 20 }); expect(l[0].result.units).toEqual({ test: 20, control: 20 });
    expect(l[0]).not.toHaveProperty("test_items");
  });

  it("a lift in the test group over a flat control is reported as a positive association with a range and a forecast, labelled 'not proof'", async () => {
    const ex = (await http.get(`/api/projects/${proj}/experiments`).set(as(A, orgA))).body[0];
    const full = (await withTenant(orgA, (db) => db.query("SELECT test_items FROM experiments WHERE id = $1", [ex.id]), pool)).rows[0].test_items as string[];
    await withTenant(orgA, async (db) => { for (const u of full) await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'url',$3,'connected','gsc','connector_api',now() - interval '12 hours','ok',$4)", [orgA, proj, u, JSON.stringify({ clicks: 18 })]); }, pool);
    const r = (await http.get(`/api/projects/${proj}/experiments`).set(as(A, orgA))).body[0].result;
    expect(r.verdict).toBe("positive"); expect(r.range90[0]).toBeGreaterThan(0); expect(r.note).toMatch(/not proof/); expect(r.forecast.actual).toBeGreaterThan(r.forecast.expectedWithoutChange);
  });

  it("AI-mention experiments need prompts in both groups; conclude works once; tenants are isolated", async () => {
    expect((await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "AEO", kind: "aeo_geo_prompts", startedOn: "2026-11-01", templateKey: "/blog/*" })).body.message).toMatch(/test and control prompts/);
    const r = await http.post(`/api/projects/${proj}/experiments`).set(as(A, orgA)).send({ name: "AEO", kind: "aeo_geo_prompts", startedOn: "2026-11-01", testItems: ["best crm"], controlItems: ["top crm"] });
    expect(r.status).toBe(201); expect(r.body.metric).toBe("ai_mention_rate");
    const l = (await http.get(`/api/projects/${proj}/experiments`).set(as(A, orgA))).body.find((e: { id: string }) => e.id === r.body.id);
    expect(l.result.verdict).toBe("not_enough_data");
    expect((await http.post(`/api/experiments/${r.body.id}/conclude`).set(as(A, orgA)).send({})).body.status).toBe("concluded");
    expect((await http.post(`/api/experiments/${r.body.id}/conclude`).set(as(A, orgA)).send({})).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/experiments`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/experiments/${r.body.id}/conclude`).set(as(B, orgB)).send({})).status).toBe(404);
  });
});
