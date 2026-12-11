import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", DAY = 86_400_000;

d("api: KPI targets and action outcomes", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: r.body.user.id as string }; };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  let A: Awaited<ReturnType<typeof mk>>, B: Awaited<ReturnType<typeof mk>>, orgA: string, orgB: string, proj: string;
  const gsc = (day: number, clicks: number) => withTenant(orgA, (db) => db.query(
    "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_site_day',$3,'connected','gsc','api',$4,'ok',$5)",
    [orgA, proj, `d${day}-${randomUUID()}`, new Date(Date.now() + day * DAY), JSON.stringify({ clicks, impressions: clicks * 10 })]), pool);

  beforeAll(async () => {
    const noQ = { async enqueue() {} };
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ }); await app.init(); http = request(app.getHttpServer());
    [A, B] = [await mk("a"), await mk("b")];
    orgA = (await http.post("/api/orgs").set(as(A)).send({ name: "A" })).body.id; orgB = (await http.post("/api/orgs").set(as(B)).send({ name: "B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "p", rootUrl: "https://kpi.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("a target on a metric with no data has a null baseline and 'no_data' progress, never 0", async () => {
    const r = await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "gsc_clicks_28d", target: 1000 });
    expect(r.status).toBe(201); expect(r.body.baseline).toBeNull();
    const l = (await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body;
    expect(l[0]).toMatchObject({ current: null, state: "no_data", pct: null });
  });

  it("baseline is captured at creation; progress follows later observations; a met target says met", async () => {
    for (let i = 1; i <= 10; i++) await gsc(-i, 10);                                 // 100 clicks in the window
    const k = (await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "gsc_clicks_28d", target: 300, dueDate: "2099-01-01" })).body;
    expect(k.baseline).toBe(100);
    for (let i = 11; i <= 20; i++) await gsc(-i, 10);                                // now 200
    let row = (await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === k.id);
    expect(row).toMatchObject({ current: 200, state: "in_progress", pct: 0.5 });
    for (let i = 21; i <= 27; i++) await gsc(-i, 30);                                // 410
    row = (await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === k.id);
    expect(row.state).toBe("met");
  });

  it("findings and keyword KPIs: unknown before the first crawl, counted after", async () => {
    const k = (await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "open_critical_high_findings", target: 0 })).body;
    expect(k.baseline).toBeNull();
    const run = await withTenant(orgA, async (db) => {
      const r = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status) VALUES ($1,$2,'r',1,1,'completed') RETURNING id", [orgA, proj])).rows[0].id;
      await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'x',1,'high','/',0.9,3,$3,$3,'{}')", [orgA, proj, r]);
      return r;
    }, pool);
    const row = (await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === k.id);
    expect(row).toMatchObject({ current: 1, state: "no_baseline" }); void run;
  });

  it("validates input and isolates tenants", async () => {
    expect((await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "nope", target: 1 })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "ai_mention_rate", target: 5 })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/kpis`).set(as(A, orgA)).send({ metric: "gsc_clicks_28d", target: -1 })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/kpis`).set(as(B, orgB)).send({ metric: "gsc_clicks_28d", target: 1 })).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/kpis`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.get(`/api/projects/${proj}/kpis`).set(as(B, orgA))).status).toBe(403);
    const id = (await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body[0].id;
    expect((await http.post(`/api/kpis/${id}/archive`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/kpis/${id}/archive`).set(as(A, orgA))).status).toBe(200);
    expect((await http.get(`/api/projects/${proj}/kpis`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === id)).toBeUndefined();
  });

  it("outcomes: a verified action is 'observing' while the window is open and carries the association label; no GSC data gives no change figure", async () => {
    const act = await withTenant(orgA, async (db) => {
      const a = (await db.query("INSERT INTO actions (org_id, project_id, title, priority_components, priority_score, technical_status) VALUES ($1,$2,'Fix titles','{}',50,'verified') RETURNING id", [orgA, proj])).rows[0].id;
      await db.query("INSERT INTO validations (org_id, action_id, passed, evidence, checked_at) VALUES ($1,$2,true,'{}', now() - interval '5 days')", [orgA, a]);
      return a;
    }, pool);
    const o = (await http.get(`/api/projects/${proj}/outcomes`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === act);
    expect(o).toMatchObject({ status: "observing", scope: "site", changePct: null });
    expect(o.label).toMatch(/not proven cause/);
    expect((await http.get(`/api/projects/${proj}/outcomes`).set(as(B, orgB))).body).toEqual([]);
  });

  it("time-to-impact: observed days to the first move in clicks; not_enough_data without a series (never 0); other tenant gets 404", async () => {
    const C = await mk("c"), orgC = (await http.post("/api/orgs").set(as(C)).send({ name: "C" })).body.id;
    const pc = (await http.post("/api/projects").set(as(C, orgC)).send({ name: "pc", rootUrl: "https://tti.test/" })).body.id;
    const mkAct = (days: number) => withTenant(orgC, async (db) => {
      const a = (await db.query("INSERT INTO actions (org_id, project_id, title, priority_components, priority_score, technical_status) VALUES ($1,$2,'Fix','{}',50,'verified') RETURNING id", [orgC, pc])).rows[0].id;
      await db.query("INSERT INTO validations (org_id, action_id, passed, evidence, checked_at) VALUES ($1,$2,true,'{}', now() - ($3 || ' days')::interval)", [orgC, a, String(days)]);
      return a;
    }, pool);
    const act = await mkAct(10);
    const er = await http.get(`/api/actions/${act}/time-to-impact`).set(as(C, orgC)); const early = er.body;
    expect(early).toMatchObject({ info_class: "observed" }); expect(early.methodology).toMatch(/time-to-impact-v1/);
    expect(early.metrics[0]).toMatchObject({ metric: "gsc_clicks", status: "not_enough_data", days: null });
    for (let d = -24; d <= 0; d++) await withTenant(orgC, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_site_day',$3,'connected','gsc','api',$4,'ok',$5)", [orgC, pc, `t${d}`, new Date(Date.now() + d * DAY), JSON.stringify({ clicks: d < -7 ? 10 : 40 })]), pool);
    const r = (await http.get(`/api/actions/${act}/time-to-impact`).set(as(C, orgC))).body.metrics[0];
    expect(r).toMatchObject({ status: "observed", direction: "up", baseline: 10 }); expect(r.days).toBeGreaterThanOrEqual(2); expect(r.days).toBeLessThanOrEqual(4);
    expect((await http.get(`/api/actions/${act}/time-to-impact`).set(as(B, orgB))).status).toBe(404);
  });
});
