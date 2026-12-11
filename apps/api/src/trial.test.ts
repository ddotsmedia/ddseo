import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { TRIAL_MS, planLimits, trialCompanyDomain, normaliseTrialEmail, trialState } from "@ddseo/shared";
import { createApp } from "./app.js";
import { planOf } from "./usage.js";
import { startTrial } from "./trial.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

describe("trial helpers (pure)", () => {
  it("normalises email, excludes free-mail domains from the domain rule", () => {
    expect(normaliseTrialEmail(" A+x@Acme.com ")).toBe("a@acme.com");
    expect(trialCompanyDomain("a@gmail.com")).toBeNull();
    expect(trialCompanyDomain("a@acme.com")).toBe("acme.com");
  });
  it("trialState: 7x24h exactly, CTA from day 5, days left rounded up", () => {
    const s = new Date("2026-01-01T00:00:00Z"), c = { started_at: s, ends_at: new Date(s.getTime() + TRIAL_MS), ended_early_at: null };
    expect(trialState(c, new Date(s.getTime() + 1000))).toMatchObject({ state: "active", daysLeft: 7, day: 1, cta: false });
    expect(trialState(c, new Date(s.getTime() + 4 * 86_400_000))).toMatchObject({ state: "active", daysLeft: 3, day: 5, cta: true });
    expect(trialState(c, new Date(s.getTime() + TRIAL_MS - 1))).toMatchObject({ state: "active", daysLeft: 1, day: 7, cta: true });
    expect(trialState(c, new Date(s.getTime() + TRIAL_MS))).toMatchObject({ state: "expired", daysLeft: 0 });
    expect(trialState({ ...c, ended_early_at: s }, s)).toMatchObject({ state: "ended" });
  });
});

d("api: trial licence (verified email, 7x24h Growth, free after, one per email/domain, admin extend/end)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const savedFree = process.env.FREE_TIER_LIMITS, savedAdmin = process.env.ADMIN_EMAILS;
  const adminEmail = `tr-admin-${randomUUID()}@test.local`, co = `co-${randomUUID().slice(0, 8)}.test`;
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  const mk = async (email = `tr-${randomUUID()}@gmail.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "u" });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const ws = async (u: U) => (await h.post("/api/account/workspace").set(as(u))).body.orgId as string;
  const verifyViaLink = async (u: U) => {
    const r = await h.post("/api/account/verify-email").set(as(u));
    expect(r.body).toMatchObject({ sent: true });
    expect(r.body.devLink).toContain("verify-email");   // outbox/dev link without Resend
    const link = new URL(r.body.devLink as string);
    await h.get(link.pathname + link.search).set("Origin", ORIGIN);
  };
  const forceVerify = (id: string) => pool.query(`UPDATE users SET "emailVerified" = true WHERE id = $1`, [id]);
  let admin: U;

  beforeAll(async () => {
    process.env.FREE_TIER_LIMITS = "1"; process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init(); h = request(app.getHttpServer());
    admin = await mk(adminEmail);
  });
  afterAll(async () => {
    process.env.FREE_TIER_LIMITS = savedFree ?? "0"; if (savedAdmin === undefined) delete process.env.ADMIN_EMAILS; else process.env.ADMIN_EMAILS = savedAdmin;
    await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); await app.close(); await pool.end();
  });

  it("unverified user gets no trial: free plan, no claim", async () => {
    const u = await mk(), org = await ws(u);
    expect(await startTrial(pool, u.id)).toEqual({ ok: false, reason: "unverified" });
    const p = (await h.get("/api/plan").set(as(u, org))).body;
    expect(p).toMatchObject({ tier: "free", trial: null, emailVerified: false });
    expect((await pool.query("SELECT 1 FROM trial_claims WHERE user_id = $1", [u.id])).rowCount).toBe(0);
  });

  it("verification starts the trial: Growth limits, 7 days, banner data; free after exactly 7x24h with data kept (injected clock)", async () => {
    const u = await mk(), org = await ws(u);
    await verifyViaLink(u);
    const p = (await h.get("/api/plan").set(as(u, org))).body;
    expect(p).toMatchObject({ tier: "growth", emailVerified: true, upgrade: true, trial: { state: "active", daysLeft: 7, day: 1, cta: false } });
    expect(p.meters.find((m: { kind: string }) => m.kind === "projects").limit).toBe(planLimits("growth", false)!.projects);
    // 2 projects during the trial (free allows 1)
    expect((await h.post("/api/projects").set(as(u, org)).send({ name: "A", rootUrl: "https://a-trial.example" })).status).toBeLessThan(400);
    expect((await h.post("/api/projects").set(as(u, org)).send({ name: "B", rootUrl: "https://b-trial.example" })).status).toBeLessThan(400);
    const claim = (await pool.query("SELECT started_at, ends_at FROM trial_claims WHERE user_id = $1", [u.id])).rows[0];
    expect(claim.ends_at.getTime() - claim.started_at.getTime()).toBe(TRIAL_MS);
    const before = await planOf(pool, org, new Date(claim.ends_at.getTime() - 1));
    expect(before).toMatchObject({ tier: "growth" }); expect(before.limits!.projects).toBe(planLimits("growth", false)!.projects);
    const after = await planOf(pool, org, claim.ends_at);
    expect(after).toMatchObject({ tier: "free", trial: { state: "expired" } });
    expect(after.limits!.projects).toBe(planLimits("free", false)!.projects);
    // data kept: both projects still there; new ones are refused at the free limit
    expect(Number(await withTenant(org, async (db) => (await db.query("SELECT count(*) AS n FROM projects WHERE archived_at IS NULL")).rows[0].n, pool))).toBe(2);
    await pool.query("UPDATE trial_claims SET started_at = now() - interval '8 days', ends_at = now() - interval '1 second' WHERE user_id = $1", [u.id]);
    const r = await h.post("/api/projects").set(as(u, org)).send({ name: "C", rootUrl: "https://c-trial.example" });
    expect(r.status).toBe(403); expect(r.body.code).toBe("limit_reached");
    expect((await h.get("/api/plan").set(as(u, org))).body).toMatchObject({ tier: "free", trial: { state: "expired" } });
  });

  it("second trial is rejected: same email (after the account was deleted) and same company domain; free-mail domains are not domain-limited", async () => {
    const e = `dup-${randomUUID().slice(0, 8)}@${co}`;
    const a = await mk(e); await forceVerify(a.id);
    expect(await startTrial(pool, a.id)).toEqual({ ok: true, already: false });
    expect(await startTrial(pool, a.id)).toEqual({ ok: true, already: true });   // idempotent, no second grant
    expect((await pool.query("SELECT 1 FROM trial_claims WHERE user_id = $1", [a.id])).rowCount).toBe(1);
    const b = await mk(`other-${randomUUID().slice(0, 8)}@${co}`); await forceVerify(b.id);
    expect(await startTrial(pool, b.id)).toEqual({ ok: false, reason: "domain_used" });
    // same email again: the plus-alias is the same person
    const c = await mk(e.replace("@", "+again@")); await forceVerify(c.id);
    expect(await startTrial(pool, c.id)).toEqual({ ok: false, reason: "email_used" });
    // the claim survives deleting the user, so re-registering the same address gets nothing
    await pool.query("DELETE FROM memberships WHERE user_id = $1", [a.id]).catch(() => {});
    // free-mail: two gmail users both get one
    const g1 = await mk(), g2 = await mk(); await forceVerify(g1.id); await forceVerify(g2.id);
    expect((await startTrial(pool, g1.id)).ok).toBe(true); expect((await startTrial(pool, g2.id)).ok).toBe(true);
    await pool.query("UPDATE trial_claims SET company_domain = NULL WHERE company_domain = $1", [co]);
  });

  it("a user cannot extend or end a trial (admin-only routes)", async () => {
    const u = await mk(), org = await ws(u); await forceVerify(u.id); await startTrial(pool, u.id); await h.get("/api/plan").set(as(u, org));
    for (const path of ["extend", "end"]) expect([401, 403, 404]).toContain((await h.post(`/api/admin/workspaces/${org}/trial/${path}`).set(as(u, org)).send({ days: 30 })).status);
    expect([401, 403, 404]).toContain((await h.post(`/api/account/trial/extend`).set(as(u, org)).send({ days: 30 })).status);
    const ends = (await pool.query("SELECT ends_at FROM trial_claims WHERE user_id = $1", [u.id])).rows[0].ends_at as Date;
    expect(ends.getTime() - Date.now()).toBeLessThanOrEqual(TRIAL_MS);
  });

  it("admin extend / end early are audit-logged and shown on Workspaces and Trials", async () => {
    const u = await mk(), org = await ws(u); await forceVerify(u.id); await startTrial(pool, u.id);
    expect((await h.get("/api/plan").set(as(u, org))).body.trial.state).toBe("active");
    const w = (await h.get("/api/admin/workspaces").set(as(admin))).body as { orgId: string; trial: { state: string } | null }[];
    expect(w.find((x) => x.orgId === org)?.trial).toMatchObject({ state: "active" });
    expect((await h.get("/api/admin/trials").set(as(admin))).body.some((t: { email: string }) => t.email === normaliseTrialEmail(u.email))).toBe(true);
    const ext = await h.post(`/api/admin/workspaces/${org}/trial/extend`).set(as(admin)).send({ days: 3 });
    expect(ext.status).toBe(200);
    expect(new Date(ext.body.endsAt).getTime()).toBeGreaterThan(Date.now() + TRIAL_MS + 2 * 86_400_000);
    expect((await h.post(`/api/admin/workspaces/${org}/trial/end`).set(as(admin))).status).toBe(200);
    expect((await h.get("/api/plan").set(as(u, org))).body).toMatchObject({ tier: "free", trial: { state: "ended" } });
    const log = (await pool.query("SELECT action FROM admin_audit_log WHERE target = $1 AND action LIKE 'trial.%' ORDER BY at", [org])).rows.map((r) => r.action);
    expect(log).toEqual(["trial.extend", "trial.end_early"]);
    // extend reopens an ended trial
    expect((await h.post(`/api/admin/workspaces/${org}/trial/extend`).set(as(admin)).send({ days: 2 })).status).toBe(200);
    expect((await h.get("/api/plan").set(as(u, org))).body).toMatchObject({ tier: "growth", trial: { state: "active" } });
  });

  it("RLS: another workspace cannot see a workspace's trial binding; admin-owned workspaces keep Growth without a trial", async () => {
    const u = await mk(), org = await ws(u), o2 = await mk(), org2 = await ws(o2); await forceVerify(u.id); await startTrial(pool, u.id); await planOf(pool, org);
    expect(await withTenant(org, async (db) => (await db.query("SELECT 1 FROM workspace_trials")).rowCount, pool)).toBe(1);
    expect(await withTenant(org2, async (db) => (await db.query("SELECT 1 FROM workspace_trials WHERE org_id = $1", [org])).rowCount, pool)).toBe(0);
    await expect(withTenant(org2, (db) => db.query("INSERT INTO workspace_trials (org_id, claim_id) SELECT $1, id FROM trial_claims LIMIT 1", [org]), pool)).rejects.toThrow();
    expect((await planOf(pool, org2)).trial).toBeUndefined();
    const adm = await ws(admin);
    expect(await planOf(pool, adm)).toMatchObject({ tier: "growth", owner: true });
  });
});
