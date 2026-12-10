import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const PW = "correct-horse-battery";

d("api: account settings (email + password, current password required)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const adminEmail = `admin-${randomUUID()}@test.local`;
  const newAdminEmail = `admin2-${randomUUID()}@test.local`;
  const saved = process.env.ADMIN_EMAILS;
  const mk = async (email: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: PW, name: "u" });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: res.body.user.id as string };
  };
  const as = (u: { cookie: string }) => ({ Cookie: u.cookie, Origin: ORIGIN });

  beforeAll(async () => {
    process.env.ADMIN_EMAILS = `${adminEmail},${newAdminEmail}`;
    // The admins table is authoritative once it has rows (other test files add some), so list these admins there too.
    await pool.query("INSERT INTO admins (email) VALUES ($1),($2) ON CONFLICT DO NOTHING", [adminEmail, newAdminEmail]);
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init();
    http = request(app.getHttpServer());
  });
  afterAll(async () => { await pool.query("DELETE FROM admins WHERE email = ANY($1)", [[adminEmail, newAdminEmail]]); process.env.ADMIN_EMAILS = saved; await app.close(); await pool.end(); });

  it("requires sign-in", async () => {
    expect((await http.post("/api/account/email").send({ currentPassword: PW, newEmail: "x@y.com" })).status).toBe(401);
    expect((await http.post("/api/account/password").send({ currentPassword: PW, newPassword: "another-long-pass" })).status).toBe(401);
  });

  it("wrong or missing current password is rejected for email and password", async () => {
    const u = await mk(`acc-${randomUUID()}@test.local`);
    const e = `n-${randomUUID()}@test.local`;
    expect((await http.post("/api/account/email").set(as(u)).send({ currentPassword: "wrong-password-1", newEmail: e })).status).toBe(403);
    expect((await http.post("/api/account/email").set(as(u)).send({ newEmail: e })).status).toBe(403);
    expect((await http.post("/api/account/password").set(as(u)).send({ currentPassword: "wrong-password-1", newPassword: "brand-new-password" })).status).toBe(403);
    expect((await pool.query("SELECT 1 FROM users WHERE email = $1", [e])).rowCount).toBe(0);
    // old password still works
    const email = (await pool.query("SELECT email FROM users WHERE id = $1", [u.id])).rows[0].email;
    expect((await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email, password: PW })).status).toBe(200);
  });

  it("changes email (lowercased, unique) and password; new credentials work, old password fails", async () => {
    const u = await mk(`acc-${randomUUID()}@test.local`);
    const other = `taken-${randomUUID()}@test.local`;
    await mk(other);
    expect((await http.post("/api/account/email").set(as(u)).send({ currentPassword: PW, newEmail: other })).status).toBe(409);
    expect((await http.post("/api/account/email").set(as(u)).send({ currentPassword: PW, newEmail: "not-an-email" })).status).toBe(400);
    const e = `New-${randomUUID()}@Test.local`;
    expect((await http.post("/api/account/email").set(as(u)).send({ currentPassword: PW, newEmail: e })).status).toBe(201);
    expect((await http.post("/api/account/password").set(as(u)).send({ currentPassword: PW, newPassword: "short" })).status).toBe(400);
    expect((await http.post("/api/account/password").set(as(u)).send({ currentPassword: PW, newPassword: "brand-new-password" })).status).toBe(201);
    expect((await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: e.toLowerCase(), password: "brand-new-password" })).status).toBe(200);
    expect((await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: e.toLowerCase(), password: PW })).status).not.toBe(200);
  });

  it("admin check uses the account's current email on every request", async () => {
    const a = await mk(adminEmail);
    expect((await http.get("/api/admin/licences").set(as(a))).status).toBe(200);
    // change to an address not in the list: access lost immediately (no cached email)
    const notListed = `plain-${randomUUID()}@test.local`;
    expect((await http.post("/api/account/email").set(as(a)).send({ currentPassword: PW, newEmail: notListed })).status).toBe(201);
    expect((await http.get("/api/admin/licences").set(as(a))).status).toBe(403);
    // change to a listed address: access regained with the same session
    expect((await http.post("/api/account/email").set(as(a)).send({ currentPassword: PW, newEmail: newAdminEmail })).status).toBe(201);
    expect((await http.get("/api/admin/licences").set(as(a))).status).toBe(200);
  });

  it("delete my account: needs current password + DELETE, works without any workspace, removes sessions and sign-in", async () => {
    const email = `del-${randomUUID()}@test.local`;
    const u = await mk(email);
    expect((await http.post("/api/account/delete").set(as(u)).send({ currentPassword: PW })).status).toBe(400);                         // no confirm
    expect((await http.post("/api/account/delete").set(as(u)).send({ currentPassword: "wrong-password-1", confirm: "DELETE" })).status).toBe(403);
    expect((await http.post("/api/account/delete").send({ currentPassword: PW, confirm: "DELETE" })).status).toBe(401);                   // signed out
    const ok = await http.post("/api/account/delete").set(as(u)).send({ currentPassword: PW, confirm: "DELETE" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, removed: true });
    expect((await pool.query("SELECT 1 FROM users WHERE id = $1", [u.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM session WHERE "userId" = $1', [u.id])).rowCount).toBe(0);
    expect((await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email, password: PW })).status).not.toBe(200);
  });

  it("delete my account: a user with workspace history is anonymised, memberships go, the workspace stays, other users cannot delete you", async () => {
    const owner = await mk(`own-${randomUUID()}@test.local`);
    const other = await mk(`oth-${randomUUID()}@test.local`);
    const org = (await http.post("/api/orgs").set(as(owner)).send({ name: "Del Org" })).body.id as string;
    await pool.query("INSERT INTO licences (key_hash, key_hint, batch, status, redeemed_by, redeemed_org, duration_days) VALUES ($1,'dele','t','redeemed',$2,$3,90)", [randomUUID(), owner.id, org]);
    // another user's delete never touches this user (it acts on the caller only)
    expect((await http.post("/api/account/delete").set(as(other)).send({ currentPassword: PW, confirm: "DELETE" })).body.ok).toBe(true);
    expect((await pool.query("SELECT 1 FROM users WHERE id = $1", [owner.id])).rowCount).toBe(1);
    const r = await http.post("/api/account/delete").set(as(owner)).send({ currentPassword: PW, confirm: "DELETE" });
    expect(r.body).toMatchObject({ ok: true, removed: false });
    const row = (await pool.query("SELECT email, disabled_at FROM users WHERE id = $1", [owner.id])).rows[0];
    expect(row.email).toMatch(/@deleted.invalid$/);
    expect(row.disabled_at).not.toBeNull();
    expect((await pool.query("SELECT 1 FROM admin_member_index WHERE user_id = $1", [owner.id])).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM admin_org_index WHERE org_id = $1", [org])).rowCount).toBe(1);
  });
});
