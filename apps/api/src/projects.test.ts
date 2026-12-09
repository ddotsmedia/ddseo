import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: projects (duplicate domains, rename, archive, isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id as string };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string }, V: { cookie: string; userId: string }, orgA: string, orgB: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init();
    http = request(app.getHttpServer());
    [A, B, V] = [await signUp("pj-a"), await signUp("pj-b"), await signUp("pj-v")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Pj A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Pj B" })).body.id;
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.userId]), pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("the same domain (any scheme, www, case, path) is rejected with a clear message; another org may use it", async () => {
    const first = await http.post("/api/projects").set(as(A, orgA)).send({ name: "Suqly", rootUrl: "https://suqly.com/" });
    expect(first.status).toBe(201);
    expect(first.body.domain).toBe("suqly.com");
    for (const u of ["http://www.SUQLY.com/shop", "https://suqly.com"]) {
      const dup = await http.post("/api/projects").set(as(A, orgA)).send({ name: "Again", rootUrl: u });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toBe("Project for this domain already exists");
      expect(dup.body).toMatchObject({ domain: "suqly.com", existingProjectId: first.body.id });
    }
    expect((await http.post("/api/projects").set(as(B, orgB)).send({ name: "Suqly B", rootUrl: "https://suqly.com/" })).status).toBe(201);
  });

  it("a hostname that merely starts with www-letters is not treated as www.", async () => {
    const a = await http.post("/api/projects").set(as(A, orgA)).send({ name: "wwwx", rootUrl: "https://wwwx.test/" });
    expect(a.body.domain).toBe("wwwx.test");
    expect((await http.post("/api/projects").set(as(A, orgA)).send({ name: "x", rootUrl: "https://x.test/" })).status).toBe(201);   // would collide if wwwx.test were stored as x.test
  });

  it("rename works; domain cannot change; viewers cannot rename or archive", async () => {
    const id = (await http.get("/api/projects").set(as(A, orgA))).body[0].id;
    expect((await http.patch(`/api/projects/${id}`).set(as(A, orgA)).send({ name: "Suqly Shop" })).body.name).toBe("Suqly Shop");
    expect((await http.patch(`/api/projects/${id}`).set(as(A, orgA)).send({ name: "" })).status).toBe(400);
    expect((await http.get(`/api/projects/${id}`).set(as(A, orgA))).body.domain).toBe("suqly.com");
    expect((await http.patch(`/api/projects/${id}`).set(as(V, orgA)).send({ name: "x" })).status).toBe(403);
    expect((await http.post(`/api/projects/${id}/archive`).set(as(V, orgA))).status).toBe(403);
  });

  it("archive hides the project, frees the domain, and is not repeatable", async () => {
    const id = (await http.get("/api/projects").set(as(A, orgA))).body[0].id;
    expect((await http.post(`/api/projects/${id}/archive`).set(as(A, orgA))).body).toEqual({ id, archived: true });
    expect((await http.get("/api/projects").set(as(A, orgA))).body.some((x: { id: string }) => x.id === id)).toBe(false);
    expect((await http.post(`/api/projects/${id}/archive`).set(as(A, orgA))).status).toBe(404);
    expect((await http.post("/api/projects").set(as(A, orgA)).send({ name: "Suqly 2", rootUrl: "https://suqly.com/" })).status).toBe(201);
  });

  it("org B cannot rename, archive or read org A's project", async () => {
    const id = (await http.get("/api/projects").set(as(A, orgA))).body[0].id;
    expect((await http.get(`/api/projects/${id}`).set(as(B, orgB))).status).toBe(404);
    expect((await http.patch(`/api/projects/${id}`).set(as(B, orgB)).send({ name: "pwn" })).status).toBe(404);
    expect((await http.post(`/api/projects/${id}/archive`).set(as(B, orgB))).status).toBe(404);
    expect((await http.patch(`/api/projects/${id}`).set(as(B, orgA)).send({ name: "pwn" })).status).toBe(403);
  });
});
