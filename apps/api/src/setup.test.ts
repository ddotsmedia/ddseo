import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";
import type { CollectQueue, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: setup checklist (observed/connected/owner-confirmed; tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const queue: CrawlQueue = { async enqueue() {} };
  const cq: CollectQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, projA: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue, collectQueue: cq });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("su-a"), await signUp("su-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Setup A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Setup B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://su.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("a fresh project is todo/unknown everywhere; nothing is claimed done", async () => {
    const r = await http.get(`/api/projects/${projA}/setup`).set(as(A, orgA));
    expect(r.status).toBe(200);
    const s = Object.fromEntries(r.body.items.map((i: { key: string; state: string }) => [i.key, i.state]));
    expect(s).toMatchObject({ gsc: "todo", ga4: "todo", bing: "todo", sitemap_found: "unknown", robots: "unknown", seo_plugin: "unknown", manual_actions: "todo", security_issues: "todo" });
    expect(r.body.trafficDrop).toBeNull();
  });

  it("owner confirmation is dated; unknown items are rejected", async () => {
    const ok = await http.post(`/api/projects/${projA}/setup/manual_actions/confirm`).set(as(A, orgA)).send({ note: "checked in GSC" });
    expect(ok.status).toBe(201);
    const r = await http.get(`/api/projects/${projA}/setup`).set(as(A, orgA));
    const item = r.body.items.find((i: { key: string }) => i.key === "manual_actions");
    expect(item.state).toBe("confirmed");
    expect(new Date(item.at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await http.post(`/api/projects/${projA}/setup/gsc/confirm`).set(as(A, orgA)).send({})).status).toBe(400);
  });

  it("org B cannot read or confirm org A's setup", async () => {
    expect((await http.get(`/api/projects/${projA}/setup`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${projA}/setup/security_issues/confirm`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/setup`).set(as(B, orgA))).status).toBe(403);
    expect((await http.get(`/api/projects/${projA}/setup`)).status).toBe(401);
  });
});
