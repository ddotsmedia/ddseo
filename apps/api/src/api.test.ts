import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct-horse-battery";

d("api: auth + tenant isolation (runtime role)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;

  async function signUp(label: string) {
    const email = `${label}-${randomUUID()}@test.local`;
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: PASSWORD, name: label });
    expect(res.status).toBe(200);
    const cookie = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    return { cookie, userId: res.body.user.id as string };
  }
  const as = (cookie: string, orgId?: string) => ({ Cookie: cookie, Origin: ORIGIN, ...(orgId ? { "x-org-id": orgId } : {}) });

  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string }, C: { cookie: string; userId: string };
  let orgA: string, orgB: string, projA: string;

  beforeAll(async () => {
    app = await createApp(pool);
    await app.init();
    http = request(app.getHttpServer());
    [A, B, C] = [await signUp("a"), await signUp("b"), await signUp("c")];
    orgA = (await http.post("/api/orgs").set(as(A.cookie)).send({ name: "Agency A" })).body.id;
    orgB = (await http.post("/api/orgs").set(as(B.cookie)).send({ name: "Agency B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A.cookie, orgA)).send({ name: "A site", rootUrl: "https://a.test/" })).body.id;
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, C.userId]), pool);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("GET /api/health is public and checks the database", async () => {
    const res = await http.get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it("rejects unauthenticated calls on every protected endpoint", async () => {
    expect((await http.get("/api/orgs")).status).toBe(401);
    expect((await http.post("/api/orgs").send({ name: "x" })).status).toBe(401);
    expect((await http.get("/api/projects").set("x-org-id", orgA)).status).toBe(401);
    expect((await http.post("/api/projects").set("x-org-id", orgA).send({ name: "x", rootUrl: "https://x.test/" })).status).toBe(401);
  });

  it("requires a valid x-org-id", async () => {
    expect((await http.get("/api/projects").set(as(A.cookie))).status).toBe(403);
    expect((await http.get("/api/projects").set(as(A.cookie, "not-a-uuid"))).status).toBe(403);
    expect((await http.get("/api/projects").set(as(A.cookie, randomUUID()))).status).toBe(403);
  });

  it("member sees own org projects", async () => {
    const res = await http.get("/api/projects").set(as(A.cookie, orgA));
    expect(res.status).toBe(200);
    expect(res.body.map((p: { id: string }) => p.id)).toEqual([projA]);
  });

  it("org B user cannot read or write org A projects (cross-tenant, header spoofing)", async () => {
    expect((await http.get("/api/projects").set(as(B.cookie, orgA))).status).toBe(403);
    expect((await http.post("/api/projects").set(as(B.cookie, orgA)).send({ name: "evil", rootUrl: "https://evil.test/" })).status).toBe(403);
    const own = await http.get("/api/projects").set(as(B.cookie, orgB));
    expect(own.status).toBe(200);
    expect(own.body).toEqual([]);
  });

  it("GET /api/orgs lists only the caller's orgs", async () => {
    expect((await http.get("/api/orgs").set(as(A.cookie))).body.map((o: { id: string }) => o.id)).toEqual([orgA]);
    expect((await http.get("/api/orgs").set(as(B.cookie))).body.map((o: { id: string }) => o.id)).toEqual([orgB]);
  });

  it("client_viewer can read but not create", async () => {
    expect((await http.get("/api/projects").set(as(C.cookie, orgA))).status).toBe(200);
    expect((await http.post("/api/projects").set(as(C.cookie, orgA)).send({ name: "x", rootUrl: "https://x.test/" })).status).toBe(403);
  });

  it("validates input", async () => {
    expect((await http.post("/api/projects").set(as(A.cookie, orgA)).send({ name: "x", rootUrl: "ftp://x.test/" })).status).toBe(400);
    expect((await http.post("/api/orgs").set(as(A.cookie)).send({ name: " " })).status).toBe(400);
  });

  it("TOTP 2FA can be enabled (returns an otpauth URI)", async () => {
    const res = await http.post("/api/auth/two-factor/enable").set(as(A.cookie)).send({ password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.totpURI).toMatch(/^otpauth:\/\/totp\//);
  });
});
