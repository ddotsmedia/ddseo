import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { TaskJobData } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: rendering checks (queued to the worker)", () => {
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
    A = await mk("rd-a"); B = await mk("rd-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Render A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Render B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "r", rootUrl: "https://www.render-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("queues a check for the project's own site only; rejects other hosts and bad input with friendly messages", async () => {
    const ok = await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "https://shop.render-a.test/p?x=1#top" });
    expect(ok.status).toBe(201); expect(ok.body).toMatchObject({ status: "queued", url: "https://shop.render-a.test/p?x=1" });
    expect(jobs[0]).toMatchObject({ orgId: orgA, projectId: proj, kind: "render_check", params: { url: "https://shop.render-a.test/p?x=1" } });
    const other = await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "https://evil.test/" });
    expect(other.status).toBe(400); expect(other.body.message).toMatch(/your own site/);
    expect((await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "http://render-a.test.evil.test/" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "ftp://render-a.test/" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "nonsense" })).body.message).toMatch(/full page address/);
    expect((await http.post(`/api/projects/${proj}/render-checks`).set(as(B, orgB)).send({ url: "https://render-a.test/" })).status).toBe(404);
  });

  it("lists the latest result per URL (null before any); failed checks carry no value; 10 per day", async () => {
    expect((await http.get(`/api/projects/${proj}/render-checks`).set(as(A, orgA))).body.checks).toBeNull();
    await withTenant(orgA, async (db) => {
      const ins = (u: string, status: string, v: unknown, ago: number) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'render_check',$3,'observed','ddseo-renderer','crawl_render',now() - ($4 || ' minutes')::interval,$5,$6)", [orgA, proj, u, String(ago), status, v === null ? null : JSON.stringify(v)]);
      await ins("https://render-a.test/a", "ok", { content: { issue: null } }, 5);
      await ins("https://render-a.test/b", "failed", null, 4);
      for (let i = 0; i < 8; i++) await ins(`https://render-a.test/x${i}`, "ok", {}, 3);
    }, pool);
    const l = (await http.get(`/api/projects/${proj}/render-checks`).set(as(A, orgA))).body.checks;
    expect(l.find((x: { url: string }) => x.url.endsWith("/b"))).toMatchObject({ status: "failed", value: null });
    const limited = await http.post(`/api/projects/${proj}/render-checks`).set(as(A, orgA)).send({ url: "https://render-a.test/new" });
    expect(limited.status).toBe(429); expect(limited.body.message).toMatch(/Try again tomorrow/);
    expect((await http.get(`/api/projects/${proj}/render-checks`).set(as(B, orgB))).status).toBe(404);
  });
});
