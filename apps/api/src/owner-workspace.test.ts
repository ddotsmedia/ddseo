import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";
import { LICENCE_LIMITS, planLimits } from "@ddseo/shared";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: internal owner workspace (admin-owned: Growth limits, no expiry, out of stats, badge)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const savedFree = process.env.FREE_TIER_LIMITS, saved2fa = process.env.ADMIN_REQUIRE_2FA;
  const ownerEmail = `own-${randomUUID()}@test.local`, viewerEmail = `view-${randomUUID()}@test.local`;   // viewerEmail only for cleanup
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  const mk = async (email = `u-${randomUUID()}@acme-test.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "u" });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const ws = async (u: U) => (await h.post("/api/account/workspace").set(as(u))).body.orgId as string;
  let ownerU: U, other: U, ownerOrg: string, otherOrg: string;

  beforeAll(async () => {
    process.env.FREE_TIER_LIMITS = "1"; process.env.ADMIN_REQUIRE_2FA = "0";
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init(); h = request(app.getHttpServer());
    ownerU = await mk(ownerEmail); other = await mk();
    ownerOrg = await ws(ownerU); otherOrg = await ws(other);
  });
  afterAll(async () => {
    process.env.FREE_TIER_LIMITS = savedFree ?? "0"; if (saved2fa === undefined) delete process.env.ADMIN_REQUIRE_2FA; else process.env.ADMIN_REQUIRE_2FA = saved2fa;
    await pool.query("DELETE FROM admins WHERE email = ANY($1)", [[ownerEmail, viewerEmail]]); await app.close(); await pool.end();
  });

  it("before the owner is an admin the workspace is on the free plan", async () => {
    expect((await h.get("/api/plan").set(as(ownerU, ownerOrg))).body).toMatchObject({ tier: "free", ownerWorkspace: false });
  });

  it("an admin-owned workspace gets Growth limits, no expiry, and the flag; the admin list shows the badge", async () => {
    await pool.query("INSERT INTO admins (email) VALUES ($1), ($2) ON CONFLICT DO NOTHING", [ownerEmail, `second-${randomUUID()}@test.local`]);
    const p = (await h.get("/api/plan").set(as(ownerU, ownerOrg))).body;
    expect(p).toMatchObject({ tier: "growth", licence: "active", ownerWorkspace: true, unlimited: false, upgrade: false });
    const lim = planLimits("growth", false)!;
    expect(p.meters.find((m: { kind: string }) => m.kind === "projects").limit).toBe(lim.projects);
    expect(p.meters.find((m: { kind: string }) => m.kind === "trackedKeywords").limit).toBe(lim.trackedKeywords);
    expect(lim.projects).toBeGreaterThan(planLimits("free", false)!.projects);
    // writes are never blocked as "licence expired": the workspace has no licence at all and stays writable
    expect((await h.post("/api/projects").set(as(ownerU, ownerOrg)).send({ name: "P", rootUrl: "https://owner-site.example" })).status).toBeLessThan(400);
    const ws2 = (await h.get("/api/admin/workspaces").set(as(ownerU))).body as { orgId: string; ownerWorkspace: boolean; limits: typeof LICENCE_LIMITS }[];
    expect(ws2.find((w) => w.orgId === ownerOrg)).toMatchObject({ ownerWorkspace: true });
    expect(ws2.find((w) => w.orgId === otherOrg)).toMatchObject({ ownerWorkspace: false });
  });

  it("negative: a non-admin keeps the free plan and the free limits", async () => {
    expect((await h.get("/api/plan").set(as(other, otherOrg))).body).toMatchObject({ tier: "free", ownerWorkspace: false, upgrade: true });
    // second project on the free workspace is refused (free = 1 project) even while an owner workspace exists
    await h.post("/api/projects").set(as(other, otherOrg)).send({ name: "A", rootUrl: "https://a-site.example" });
    const r2 = await h.post("/api/projects").set(as(other, otherOrg)).send({ name: "B", rootUrl: "https://b-site.example" });
    expect(r2.status).toBe(403); expect(r2.body.code).toBe("limit_reached");
    expect((await h.get("/api/plan").set(as(other, otherOrg))).body).toMatchObject({ tier: "free", ownerWorkspace: false });
  });

  it("negative cross-tenant: the owner workspace's plan does not apply to another org and the admin cannot read its tenant routes", async () => {
    expect((await h.get("/api/plan").set(as(ownerU, otherOrg))).status).toBe(403);   // owner is not a member of the free workspace
    expect((await h.get("/api/plan").set(as(other, ownerOrg))).status).toBe(403);
  });

  it("removing the admin withdraws the owner plan; with 2FA required, an admin without two-factor is not enough", async () => {
    process.env.ADMIN_REQUIRE_2FA = "1";
    try {
      expect((await h.get("/api/plan").set(as(ownerU, ownerOrg))).body).toMatchObject({ tier: "free", ownerWorkspace: false });
      await pool.query(`UPDATE users SET "twoFactorEnabled" = true WHERE id = $1`, [ownerU.id]);
      expect((await h.get("/api/plan").set(as(ownerU, ownerOrg))).body).toMatchObject({ tier: "growth", ownerWorkspace: true });
    } finally { process.env.ADMIN_REQUIRE_2FA = "0"; }
    await pool.query("DELETE FROM admins WHERE email = $1", [ownerEmail]);
    // 2 admins existed above (table authoritative), now the owner is not listed
    expect((await h.get("/api/plan").set(as(ownerU, ownerOrg))).body).toMatchObject({ tier: "free", ownerWorkspace: false });
  });

  it("owner workspaces and admins stay out of platform stats (signups, workspace metrics)", async () => {
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [ownerEmail]);
    const dashAdmin = await mk(`dash-${randomUUID()}@test.local`); await pool.query("INSERT INTO admins (email) VALUES ($1)", [dashAdmin.email]);
    try {
      const d = (await h.get("/api/admin/dashboard").set(as(dashAdmin))).body;
      const emails = (d.tables.latestSignups as { email: string }[]).map((r) => r.email);
      expect(emails).not.toContain(ownerEmail); expect(emails).not.toContain(dashAdmin.email);
    } finally { await pool.query("DELETE FROM admins WHERE email = $1", [dashAdmin.email]); }
  });
});
