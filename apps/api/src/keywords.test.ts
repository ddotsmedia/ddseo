import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";
import type { CollectQueue, CrawlQueue, RankJobData, RankQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: keyword sets and rank checks (tenant isolation, no provider call without credentials)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: RankJobData[] = [];
  const rq: RankQueue = { async enqueue(j) { jobs.push(j); } };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, projA: string;
  const saved = { l: process.env.DFS_LOGIN, p: process.env.DFS_PASSWORD };

  beforeAll(async () => {
    delete process.env.DFS_LOGIN; delete process.env.DFS_PASSWORD;
    app = await createApp(pool, { queue: { async enqueue() {} } as CrawlQueue, collectQueue: { async enqueue() {} } as CollectQueue, rankQueue: rq });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("kw-a"), await signUp("kw-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "KW A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "KW B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://kw.test/" })).body.id;
  });
  afterAll(async () => { process.env.DFS_LOGIN = saved.l; process.env.DFS_PASSWORD = saved.p; await app.close(); await pool.end(); });

  it("creates a set, lists keywords with no rank yet (null, not zero)", async () => {
    expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "core", keywords: [{ text: "seo dubai", lang: "en" }, { text: "تحسين محركات البحث", lang: "ar" }] })).status).toBe(201);
    const r = await http.get(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA));
    expect(r.body).toHaveLength(2);
    expect(r.body[0]).toMatchObject({ status: null, rank: null });
  });
  it("validates input", async () => {
    expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "x", keywords: [] })).status).toBe(400);
    expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "x", keywords: [{ text: "a", lang: "english" }] })).status).toBe(400);
  });
  it("rank-check refuses without provider credentials and never enqueues", async () => {
    const r = await http.post(`/api/projects/${projA}/rank-check`).set(as(A, orgA));
    expect(r.status).toBe(503);
    expect(jobs).toHaveLength(0);
  });
  it("with credentials it queues one job", async () => {
    process.env.DFS_LOGIN = "l"; process.env.DFS_PASSWORD = "p";
    const r = await http.post(`/api/projects/${projA}/rank-check`).set(as(A, orgA));
    delete process.env.DFS_LOGIN; delete process.env.DFS_PASSWORD;
    expect(r.status).toBe(202);
    expect(jobs).toEqual([{ orgId: orgA, projectId: projA }]);
  });
  it("org B cannot read, create or trigger for org A's project", async () => {
    expect((await http.get(`/api/projects/${projA}/keyword-sets`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(B, orgB)).send({ name: "x", keywords: [{ text: "a", lang: "en" }] })).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/keyword-sets`).set(as(B, orgA))).status).toBe(403);
    expect((await http.get(`/api/projects/${projA}/keyword-sets`)).status).toBe(401);
  });
});
