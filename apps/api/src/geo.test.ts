import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { AiJobData, AiQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: GEO cohorts and AI answer metrics", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: AiJobData[] = [];
  const aq: AiQueue = { async enqueue(j) { jobs.push(j); } };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string, cohort: string;
  const saved = { l: process.env.DFS_LOGIN, p: process.env.DFS_PASSWORD };

  beforeAll(async () => {
    delete process.env.DFS_LOGIN; delete process.env.DFS_PASSWORD;
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: aq });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("geo-a"), await signUp("geo-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Geo A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Geo B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://ddots.ae/" })).body.id;
  });
  afterAll(async () => { process.env.DFS_LOGIN = saved.l; process.env.DFS_PASSWORD = saved.p; await app.close(); await pool.end(); });

  it("creates a cohort; the same name again is version 2", async () => {
    const body = { name: "core", lang: "en", region: "ae", prompts: ["best seo agency dubai", "top seo companies uae"], aliases: [{ alias: "Ddotsmedia", script: "latin" }, { alias: "دوتس ميديا", script: "arabic" }] };
    const r1 = await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send(body);
    expect(r1.status).toBe(201);
    cohort = r1.body.id;
    expect(r1.body.version).toBe(1);
    expect((await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send(body)).body.version).toBe(2);
    expect((await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send({ ...body, aliases: [] })).status).toBe(400);
  });

  it("metrics: interface and model_api are separate series; failures lower coverage not the rate; corrections win", async () => {
    const [p1, p2] = await withTenant(orgA, async (db) => (await db.query("SELECT id FROM prompts WHERE cohort_id = $1 ORDER BY text", [cohort])).rows.map((r) => r.id as string), pool);
    const ins = (prompt: string, surface: string, method: string, status: string, ext: unknown) => withTenant(orgA, (db) => db.query(
      `INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,$5,$6,$7,1,now(),$8,'[]',$9)`,
      [orgA, proj, cohort, prompt, surface, method, status, status === "ok" ? "text" : null, ext === null ? null : JSON.stringify(ext)]), pool);
    await ins(p1!, "chatgpt", "ai_interface", "ok", { mentions: ["Ddotsmedia"], mentionsBrand: true, citedDomains: ["ddots.ae"], extractor: "rules-v1" });
    await ins(p2!, "chatgpt", "ai_interface", "ok", { mentions: ["Rival"], mentionsBrand: false, citedDomains: ["rival.test"], extractor: "rules-v1" });
    await ins(p1!, "chatgpt", "ai_model_api", "ok", { mentions: [], mentionsBrand: false, citedDomains: [], extractor: "rules-v1" });
    await ins(p2!, "chatgpt", "ai_model_api", "failed", null);
    const m = (await http.get(`/api/cohorts/${cohort}/metrics`).set(as(A, orgA))).body;
    const iface = m.series.find((s: { method: string }) => s.method === "ai_interface");
    const model = m.series.find((s: { method: string }) => s.method === "ai_model_api");
    expect(iface.mentionRate).toMatchObject({ numerator: 1, denominator: 2, rate: 0.5 });
    expect(iface.citationRate).toMatchObject({ numerator: 1, denominator: 2 });
    expect(model.mentionRate).toMatchObject({ numerator: 0, denominator: 1 });
    expect(model.coverage).toMatchObject({ numerator: 1, denominator: 2, failures: { failed: 1 } });

    const answers = (await http.get(`/api/cohorts/${cohort}/answers`).set(as(A, orgA))).body;
    const target = answers.find((a: { method: string; status: string }) => a.method === "ai_model_api" && a.status === "ok");
    expect((await http.post(`/api/answers/${target.id}/correct`).set(as(A, orgA)).send({ mentionsBrand: true, mentions: ["Ddotsmedia"], citedDomains: [] })).status).toBe(201);
    const m2 = (await http.get(`/api/cohorts/${cohort}/metrics`).set(as(A, orgA))).body;
    expect(m2.series.find((s: { method: string }) => s.method === "ai_model_api").mentionRate).toMatchObject({ numerator: 1, denominator: 1 });
    const failedRow = answers.find((a: { status: string }) => a.status === "failed");
    expect((await http.post(`/api/answers/${failedRow.id}/correct`).set(as(A, orgA)).send({ mentionsBrand: true })).status).toBe(404);
  });

  it("collect refuses without credentials and queues with them", async () => {
    expect((await http.post(`/api/cohorts/${cohort}/collect`).set(as(A, orgA))).status).toBe(503);
    expect(jobs).toHaveLength(0);
    process.env.DFS_LOGIN = "l"; process.env.DFS_PASSWORD = "p";
    const r = await http.post(`/api/cohorts/${cohort}/collect`).set(as(A, orgA));
    delete process.env.DFS_LOGIN; delete process.env.DFS_PASSWORD;
    expect(r.status).toBe(202);
    expect(jobs).toEqual([{ orgId: orgA, cohortId: cohort }]);
  });

  it("org B cannot see, collect, correct or read metrics for org A's cohort", async () => {
    expect((await http.get(`/api/projects/${proj}/cohorts`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.get(`/api/cohorts/${cohort}/metrics`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/cohorts/${cohort}/answers`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.post(`/api/projects/${proj}/cohorts`).set(as(B, orgB)).send({ name: "x", lang: "en", region: "AE", prompts: ["p"], aliases: [{ alias: "ab" }] })).status).toBe(404);
    expect((await http.get(`/api/cohorts/${cohort}/metrics`).set(as(B, orgA))).status).toBe(403);
  });
});
