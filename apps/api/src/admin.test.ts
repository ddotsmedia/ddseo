import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";
import { BullQueueAdmin, type QueueAdmin } from "./admin-queues.js";
import { LastAdminError, addAdmin, removeAdmin, toCsv } from "./admin.service.js";
import { reserveBudget, settleBudget, ProviderDisabledError } from "@ddseo/db";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

/** In-memory queue admin: deterministic route tests without Redis state. */
class FakeQueues implements QueueAdmin {
  paused = new Set<string>(); jobs = new Map<string, { id: string; name: string; reason: string; attempts: number; at: number }>([["j1", { id: "j1", name: "crawl", reason: "boom", attempts: 3, at: 1 }]]);
  async counts(n: string) { return { waiting: 2, active: 1, delayed: 0, failed: this.jobs.size, completed: 9, paused: this.paused.has(n) }; }
  async pause(n: string) { this.paused.add(n); } async resume(n: string) { this.paused.delete(n); }
  async failed() { return [...this.jobs.values()]; }
  async retry(_n: string, id: string) { return this.jobs.delete(id); }
  async remove(_n: string, id: string) { return this.jobs.delete(id); }
  async redisInfo() { return { used_memory: "1048576", used_memory_peak: "2097152" }; }
}

d("api: admin panel", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const crawls: unknown[] = [];
  const mk = async (email: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "User" });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: res.body.user.id as string, email };
  };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const auditCount = async (action?: string) => Number((await pool.query("SELECT count(*) AS n FROM admin_audit_log WHERE ($1::text IS NULL OR action = $1)", [action ?? null])).rows[0].n);
  let admin: Awaited<ReturnType<typeof mk>>, plain: Awaited<ReturnType<typeof mk>>, victim: Awaited<ReturnType<typeof mk>>, other: Awaited<ReturnType<typeof mk>>;
  let org: string, orgB: string;
  const fake = new FakeQueues();

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue(j) { crawls.push(j); } }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} }, queueAdmin: fake });
    await app.init();
    http = request(app.getHttpServer());
    admin = await mk(`adm-${randomUUID()}@test.local`);
    plain = await mk(`plain-${randomUUID()}@test.local`);
    victim = await mk(`victim-${randomUUID()}@acme-test.com`);
    other = await mk(`other-${randomUUID()}@test.local`);
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [admin.email]);
    org = (await http.post("/api/orgs").set(as(victim)).send({ name: "Victim Org" })).body.id;
    orgB = (await http.post("/api/orgs").set(as(other)).send({ name: "Other Org" })).body.id;
    await http.post("/api/projects").set(as(victim, org)).send({ name: "vp", rootUrl: "https://victim-site.test/" });
  });
  afterAll(async () => { await pool.query("DELETE FROM admins WHERE email = $1", [admin.email]); await app.close(); await pool.end(); });

  it("only admins in the table pass; everyone else gets 403, signed-out gets 403", async () => {
    for (const path of ["/api/admin/dashboard", "/api/admin/users", "/api/admin/workspaces", "/api/admin/requests", "/api/admin/projects", "/api/admin/queues", "/api/admin/providers", "/api/admin/system", "/api/admin/emails", "/api/admin/settings", "/api/admin/admins", "/api/admin/audit", "/api/admin/audit.csv", "/api/admin/licences", "/api/admin/me"]) {
      expect((await http.get(path).set(as(plain))).status, path).toBe(403);
      expect((await http.get(path)).status, path).toBe(403);
      expect((await http.get(path).set(as(admin))).status, path).toBe(200);
    }
    for (const [m, path] of [["post", "/api/admin/licences"], ["put", "/api/admin/settings"], ["post", `/api/admin/users/${plain.id}/disable`], ["post", `/api/admin/workspaces/${org}/suspend`], ["post", "/api/admin/admins"], ["post", "/api/admin/emails/test"]] as const) {
      expect((await http[m](path).set(as(plain)).send({})).status, path).toBe(403);
    }
  });

  it("ADMIN_EMAILS is only a bootstrap fallback while the table is empty; the check uses the current email", async () => {
    const saved = process.env.ADMIN_EMAILS;
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("DELETE FROM admins");   // rolled back below
      const { isAdminEmail } = await import("./admin.service.js");
      process.env.ADMIN_EMAILS = `Boot-${plain.email.toUpperCase()}`;
      expect(await isAdminEmail(c as unknown as pg.Pool, `boot-${plain.email}`)).toBe(true);
      await c.query("INSERT INTO admins (email) VALUES ('someone@else.test')");
      expect(await isAdminEmail(c as unknown as pg.Pool, `boot-${plain.email}`)).toBe(false);   // table now authoritative
    } finally { await c.query("ROLLBACK"); c.release(); process.env.ADMIN_EMAILS = saved; if (saved === undefined) delete process.env.ADMIN_EMAILS; }
    // a user whose email is changed away from the listed address loses access immediately
    const u = await mk(`chg-${randomUUID()}@test.local`);
    await pool.query("INSERT INTO admins (email) VALUES ($1)", [u.email]);
    expect((await http.get("/api/admin/me").set(as(u))).status).toBe(200);
    await pool.query("UPDATE users SET email = $2 WHERE id = $1", [u.id, `moved-${randomUUID()}@test.local`]);
    expect((await http.get("/api/admin/me").set(as(u))).status).toBe(403);
    await pool.query("DELETE FROM admins WHERE email = $1", [u.email]);
  });

  it("2FA is enforced unless ADMIN_REQUIRE_2FA=0", async () => {
    process.env.ADMIN_REQUIRE_2FA = "1";
    try {
      const r = await http.get("/api/admin/me").set(as(admin));
      expect(r.status).toBe(403); expect(r.body.code).toBe("admin_2fa_required");
      await pool.query(`UPDATE users SET "twoFactorEnabled" = true WHERE id = $1`, [admin.id]);
      expect((await http.get("/api/admin/me").set(as(admin))).status).toBe(200);
      const st = (await http.get("/api/account/status").set(as(admin))).body;
      expect(st).toMatchObject({ admin: true, twoFactor: true, require2fa: true });
    } finally { process.env.ADMIN_REQUIRE_2FA = "0"; await pool.query(`UPDATE users SET "twoFactorEnabled" = false WHERE id = $1`, [admin.id]); }
    expect((await http.get("/api/account/status").set(as(plain))).body).toMatchObject({ admin: false });
  });

  it("admins: add by email, audited, last admin cannot be removed", async () => {
    const e = `new-admin-${randomUUID()}@test.local`;
    const n0 = await auditCount("admin.add");
    expect((await http.post("/api/admin/admins").set(as(admin)).send({ email: "nope" })).status).toBe(400);
    expect((await http.post("/api/admin/admins").set(as(admin)).send({ email: e.toUpperCase() })).status).toBe(200);
    expect(await auditCount("admin.add")).toBe(n0 + 1);
    const list = (await http.get("/api/admin/admins").set(as(admin))).body;
    expect(list.admins.map((a: { email: string }) => a.email)).toContain(e);
    expect((await http.delete(`/api/admin/admins/${encodeURIComponent(e)}`).set(as(admin))).status).toBe(200);
    expect((await http.delete(`/api/admin/admins/${encodeURIComponent(e)}`).set(as(admin))).status).toBe(404);
    // last-admin rule, checked inside a rolled-back transaction so parallel files are untouched
    const c = await pool.connect();
    const ctx = { userId: admin.id, email: admin.email, ip: "x" };
    try {
      await c.query("BEGIN");
      await c.query("DELETE FROM admins WHERE email <> $1", [admin.email]);
      await expect(removeAdmin(c as unknown as pg.Pool, ctx, admin.email)).rejects.toBeInstanceOf(LastAdminError);
      expect((await c.query("SELECT count(*)::int AS n FROM admins")).rows[0].n).toBe(1);
      expect(await addAdmin(c as unknown as pg.Pool, ctx, "second@test.local")).toBe(true);
      expect(await removeAdmin(c as unknown as pg.Pool, ctx, admin.email)).toBe(true);
    } finally { await c.query("ROLLBACK"); c.release(); }
  });

  it("users: list/search/detail, disable signs the user out, enable restores, revoke sessions, secrets never shown", async () => {
    const list = (await http.get(`/api/admin/users?q=${encodeURIComponent("victim-")}`).set(as(admin))).body;
    expect(list.some((u: { id: string }) => u.id === victim.id)).toBe(true);
    expect(list.every((u: { email: string }) => u.email.includes("victim-"))).toBe(true);
    const detail = (await http.get(`/api/admin/users/${victim.id}`).set(as(admin))).body;
    expect(detail.workspaces.map((w: { org_id: string }) => w.org_id)).toContain(org);
    expect(JSON.stringify(detail)).not.toMatch(/token|password/i);
    expect((await http.get("/api/admin/users/not-a-uuid").set(as(admin))).status).toBe(400);
    const before = await auditCount();
    expect((await http.post(`/api/admin/users/${admin.id}/disable`).set(as(admin))).status).toBe(400);   // not yourself
    expect((await http.post(`/api/admin/users/${victim.id}/disable`).set(as(admin))).status).toBe(200);
    expect((await http.get("/api/orgs").set(as(victim))).status).toBe(401);                                // session gone
    const signIn = await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: victim.email, password: "correct-horse-battery" });
    expect(signIn.status).not.toBe(200);
    expect((await http.post(`/api/admin/users/${victim.id}/enable`).set(as(admin))).status).toBe(200);
    const again = await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: victim.email, password: "correct-horse-battery" });
    expect(again.status).toBe(200);
    Object.assign(victim, { cookie: (again.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") });
    expect((await http.post(`/api/admin/users/${victim.id}/revoke-sessions`).set(as(admin))).body.revoked).toBeGreaterThan(0);
    expect((await http.get("/api/orgs").set(as(victim))).status).toBe(401);
    const re = await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: victim.email, password: "correct-horse-battery" });
    Object.assign(victim, { cookie: (re.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") });
    const fr = await http.post(`/api/admin/users/${victim.id}/force-reset`).set(as(admin));
    expect(fr.status).toBe(200);
    expect((await pool.query("SELECT count(*)::int AS n FROM email_outbox WHERE to_email = $1 AND kind = 'password_reset'", [victim.email])).rows[0].n).toBe(1);
    const rv = await http.post(`/api/admin/users/${victim.id}/resend-verification`).set(as(admin));
    expect([200, 409]).toContain(rv.status);
    expect(await auditCount()).toBeGreaterThanOrEqual(before + 5);
    expect((await http.get("/api/admin/users?filter=disabled").set(as(admin))).status).toBe(200);
    // sign back in for later tests
    const s = await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: victim.email, password: "correct-horse-battery" });
    Object.assign(victim, { cookie: (s.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") });
  });

  it("workspaces: list/detail, limits override enforced, suspend makes it read-only, extend, view-as is read-only and logged", async () => {
    const ws = (await http.get("/api/admin/workspaces?q=victim%20org").set(as(admin))).body;
    expect(ws.find((w: { orgId: string }) => w.orgId === org)).toMatchObject({ name: "Victim Org", members: 1 });
    const key = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    expect((await http.post("/api/licences/redeem").set(as(victim)).send({ key, orgId: org })).status).toBe(201);
    const det = (await http.get(`/api/admin/workspaces/${org}`).set(as(admin))).body;
    expect(det.licence.state).toBe("active");
    expect(det.projects).toHaveLength(1);
    expect(det.members.map((m: { email: string }) => m.email)).toContain(victim.email);
    // limits override: 1 project allowed -> second is refused with the friendly limit error
    expect((await http.put(`/api/admin/workspaces/${org}/limits`).set(as(admin)).send({ projects: -1 })).status).toBe(400);
    expect((await http.put(`/api/admin/workspaces/${org}/limits`).set(as(admin)).send({ projects: 1 })).status).toBe(200);
    const blocked = await http.post("/api/projects").set(as(victim, org)).send({ name: "second", rootUrl: "https://second-victim.test/" });
    expect(blocked.status).toBe(403); expect(blocked.body.code).toBe("limit_reached");
    expect((await http.get("/api/licence").set(as(victim, org))).body.limits.projects).toBe(1);
    expect((await http.put(`/api/admin/workspaces/${org}/limits`).set(as(admin)).send({ projects: 5 })).status).toBe(200);
    expect((await http.post("/api/projects").set(as(victim, org)).send({ name: "second", rootUrl: "https://second-victim.test/" })).status).toBe(201);
    await http.put(`/api/admin/workspaces/${org}/limits`).set(as(admin)).send({});                     // reset overrides
    // suspend: writes refused, reads still allowed
    expect((await http.post(`/api/admin/workspaces/${org}/suspend`).set(as(admin))).status).toBe(200);
    const ro = await http.post("/api/projects").set(as(victim, org)).send({ name: "third", rootUrl: "https://third-victim.test/" });
    expect(ro.status).toBe(403); expect(ro.body.code).toBe("licence_inactive");
    expect((await http.get("/api/projects").set(as(victim, org))).status).toBe(200);
    expect((await http.post(`/api/admin/workspaces/${org}/unsuspend`).set(as(admin))).status).toBe(200);
    // extend
    const ex = await http.post(`/api/admin/workspaces/${org}/extend`).set(as(admin)).send({ days: 30 });
    expect(Math.round((new Date(ex.body.expiresAt).getTime() - Date.now()) / 86_400_000)).toBe(120);
    expect((await http.post(`/api/admin/workspaces/${orgB}/extend`).set(as(admin)).send({})).status).toBe(404);   // no licence
    // view as: read-only snapshot of exactly that org, logged, no secrets
    const n0 = await auditCount("workspace.view_as");
    const v = await http.get(`/api/admin/workspaces/${org}/view`).set(as(admin));
    expect(v.status).toBe(200); expect(v.body.readOnly).toBe(true);
    expect(JSON.stringify(v.body)).toContain("victim-site.test");
    expect(JSON.stringify(v.body)).not.toContain("Other Org");
    expect(JSON.stringify(v.body)).not.toMatch(/ciphertext|token/i);
    expect(await auditCount("workspace.view_as")).toBe(n0 + 1);
    expect((await http.post(`/api/admin/workspaces/${org}/view`).set(as(admin)).send({})).status).toBe(404);   // no write verbs exist
  });

  it("tenant isolation is untouched: the runtime role still sees no tenant rows without a tenant context, and other users cannot reach admin data", async () => {
    expect((await pool.query("SELECT count(*)::int AS n FROM projects")).rows[0].n).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS n FROM organisations")).rows[0].n).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS n FROM memberships")).rows[0].n).toBe(0);
    // the directory holds only names/roles and contains both orgs for the admin, but a normal user's org list is still their own
    const mine = (await http.get("/api/orgs").set(as(other))).body.map((o: { id: string }) => o.id);
    expect(mine).toEqual([orgB]);
    expect((await http.get("/api/projects").set(as(other, org))).status).toBe(403);                 // other tenant's org header
    expect((await http.get(`/api/admin/workspaces/${org}`).set(as(other))).status).toBe(403);
    expect((await http.get(`/api/admin/workspaces/${org}/view`).set(as(victim))).status).toBe(403);  // even the workspace's own owner
    const idx = (await pool.query("SELECT org_id FROM admin_org_index WHERE org_id = ANY($1)", [[org, orgB]])).rows.length;
    expect(idx).toBe(2);
  });

  it("licences: bind unused only, CSV export has no plain keys, batches and history", async () => {
    const created = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 2, batch: `adm-${randomUUID().slice(0, 6)}` })).body;
    const row = (await http.get(`/api/admin/licences?batch=${created.batch}`).set(as(admin))).body[0];
    expect((await http.post(`/api/admin/licences/${row.id}/bind`).set(as(admin)).send({ email: "bad" })).status).toBe(400);
    const b = await http.post(`/api/admin/licences/${row.id}/bind`).set(as(admin)).send({ email: "Bound@Example.com", domain: "@example.com" });
    expect(b.body).toMatchObject({ bound_email: "bound@example.com", bound_domain: "example.com" });
    const csv = (await http.get(`/api/admin/licences/export.csv?batch=${created.batch}`).set(as(admin)));
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text.split("\n")).toHaveLength(3);
    expect(csv.text).not.toContain(created.keys[0]);
    expect((await http.get("/api/admin/licences/batches").set(as(admin))).body.some((x: { batch: string }) => x.batch === created.batch)).toBe(true);
    expect(Array.isArray((await http.get("/api/admin/licences/history").set(as(admin))).body)).toBe(true);
    await http.post(`/api/admin/licences/${row.id}/revoke`).set(as(admin));
    expect((await http.post(`/api/admin/licences/${row.id}/bind`).set(as(admin)).send({ email: "x@y.com" })).status).toBe(404);   // no longer unused
    expect(toCsv(["a"], [{ a: "=cmd()" }])).toContain("\"'=cmd()\"");   // formula-safe
  });

  it("licence requests: pending queue, approve creates a bound key and emails it, reject needs a reason and emails", async () => {
    const mkReq = async (email: string, verified = true) => (await pool.query("INSERT INTO licence_requests (email, email_norm, company, site, note, token_hash, verified_at) VALUES ($1,$1,'Co','https://co.test','hello',$2,$3) RETURNING id", [email, randomUUID(), verified ? new Date() : null])).rows[0].id as string;
    const a = await mkReq(`req-a-${randomUUID()}@acme-co.test`), r = await mkReq(`req-r-${randomUUID()}@acme-co.test`), u = await mkReq(`req-u-${randomUUID()}@acme-co.test`, false);
    const pending = (await http.get("/api/admin/requests?state=pending").set(as(admin))).body;
    expect(pending.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([a, r]));
    expect(pending.map((x: { id: string }) => x.id)).not.toContain(u);
    expect((await http.get("/api/admin/requests?state=unverified").set(as(admin))).body.map((x: { id: string }) => x.id)).toContain(u);
    const ap = await http.post(`/api/admin/requests/${a}/approve`).set(as(admin));
    expect(ap.status).toBe(200); expect(ap.body.approved).toBe(true);
    if (!ap.body.emailed) expect(ap.body.key).toMatch(/^DDSEO-/);                     // no mail provider in tests: key handed to the admin once
    const stored = (await pool.query("SELECT l.bound_email, l.status FROM licence_requests r JOIN licences l ON l.id = r.licence_id WHERE r.id = $1", [a])).rows[0];
    expect(stored.status).toBe("unused"); expect(stored.bound_email).toMatch(/^req-a-/);
    expect((await http.post(`/api/admin/requests/${a}/approve`).set(as(admin))).status).toBe(409);
    expect((await http.post(`/api/admin/requests/${r}/reject`).set(as(admin)).send({})).status).toBe(400);
    expect((await http.post(`/api/admin/requests/${r}/reject`).set(as(admin)).send({ reason: "Not a real company" })).status).toBe(200);
    expect((await pool.query("SELECT 1 FROM email_outbox WHERE kind = 'licence_rejected' AND dedupe_key = $1", [`licence_rejected:${r}`])).rows).toHaveLength(1);
    const states = Object.fromEntries((await http.get("/api/admin/requests").set(as(admin))).body.map((x: { id: string; state: string }) => [x.id, x.state]));
    expect(states[a]).toBe("approved"); expect(states[r]).toBe("rejected"); expect(states[u]).toBe("unverified");
  });

  it("projects: list across workspaces, re-run crawl enqueues, archive; wrong org id cannot touch another org's project", async () => {
    const all = (await http.get("/api/admin/projects?q=victim%20org").set(as(admin))).body;
    const p = all.find((x: { domain: string }) => x.domain.includes("victim-site"));
    expect(p).toBeTruthy();
    const rc = await http.post(`/api/admin/projects/${org}/${p.id}/recrawl`).set(as(admin));
    expect(rc.status).toBe(200);
    expect(crawls).toContainEqual({ orgId: org, runId: rc.body.runId });
    expect((await http.post(`/api/admin/projects/${orgB}/${p.id}/recrawl`).set(as(admin))).status).toBe(404);   // RLS: project is not in that org
    expect((await http.post(`/api/admin/projects/${orgB}/${p.id}/archive`).set(as(admin))).status).toBe(404);
    expect((await http.post(`/api/admin/projects/${org}/${p.id}/archive`).set(as(admin))).status).toBe(200);
    expect((await http.post(`/api/admin/projects/${org}/${p.id}/archive`).set(as(admin))).status).toBe(404);
  });

  it("queues: counts, failed jobs, retry/remove, pause/resume, unknown queue; stuck crawls listed", async () => {
    const q = (await http.get("/api/admin/queues").set(as(admin))).body;
    expect(q.queues.map((x: { name: string }) => x.name)).toContain("ddseo-crawl");
    expect(q.queues[0]).toMatchObject({ waiting: 2, active: 1, failed: 1 });
    expect((await http.get("/api/admin/queues/ddseo-crawl/failed").set(as(admin))).body[0]).toMatchObject({ id: "j1", reason: "boom" });
    expect((await http.get("/api/admin/queues/not-a-queue/failed").set(as(admin))).status).toBe(404);
    expect((await http.post("/api/admin/queues/ddseo-crawl/pause").set(as(admin))).body.paused).toBe(true);
    expect(fake.paused.has("ddseo-crawl")).toBe(true);
    expect((await http.post("/api/admin/queues/ddseo-crawl/resume").set(as(admin))).body.paused).toBe(false);
    expect((await http.post("/api/admin/queues/ddseo-crawl/jobs/j1/retry").set(as(admin))).status).toBe(200);
    expect((await http.post("/api/admin/queues/ddseo-crawl/jobs/j1/remove").set(as(admin))).status).toBe(404);
    // a stuck crawl (running, no progress for 15 minutes) is listed
    const { withTenant } = await import("@ddseo/db");
    const proj = (await withTenant(orgB, async (db) => {
      const pid = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'stuck','https://stuck.test/') RETURNING id", [orgB])).rows[0].id;
      await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, started_at, last_progress_at) VALUES ($1,$2,'v',10,2,'running', now() - interval '20 minutes', now() - interval '15 minutes')", [orgB, pid]);
      return pid;
    }, pool)) as string;
    const q2 = (await http.get("/api/admin/queues").set(as(admin))).body;
    expect(q2.stuckCrawls.some((s: { project_id: string; orgId: string }) => s.project_id === proj && s.orgId === orgB)).toBe(true);
  });

  it("the real BullMQ queue admin reports counts", async () => {
    const real = new BullQueueAdmin();
    try {
      const c = await real.counts("ddseo-task");
      expect(c).toMatchObject({ paused: false });
      expect(typeof c.waiting).toBe("number");
      expect(await real.failed("ddseo-task", 5)).toBeInstanceOf(Array);
      expect(await real.retry("ddseo-task", "does-not-exist")).toBe(false);
    } finally { await real.onApplicationShutdown(); }
  });

  it("providers: status without secrets, cap and kill switch editable and enforced when reserving budget", async () => {
    const before = (await http.get("/api/admin/providers").set(as(admin))).body;
    const dfs = before.find((p: { id: string }) => p.id === "dataforseo");
    expect(dfs).toMatchObject({ enabled: true });
    expect(JSON.stringify(before)).not.toMatch(/"(secret|token|key|value)":/i);
    expect((await http.put("/api/admin/providers/nope").set(as(admin)).send({ enabled: false })).status).toBe(404);
    expect((await http.put("/api/admin/providers/pagespeed").set(as(admin)).send({ capUsd: -3 })).status).toBe(400);
    // kill switch on a provider id nothing else in the test run uses ("bing") keeps parallel suites safe; enforcement is proven on the shared function with a scratch provider id
    expect((await http.put("/api/admin/providers/bing").set(as(admin)).send({ enabled: false, capUsd: 5 })).body).toEqual({ id: "bing", enabled: false, capUsd: 5 });
    expect((await http.get("/api/admin/providers").set(as(admin))).body.find((p: { id: string }) => p.id === "bing")).toMatchObject({ enabled: false, capUsd: 5 });
    const { assertProviderAllowed } = await import("@ddseo/db");
    await expect(assertProviderAllowed("bing", pool)).rejects.toBeInstanceOf(ProviderDisabledError);
    await http.put("/api/admin/providers/bing").set(as(admin)).send({ enabled: true });
    await pool.query("INSERT INTO provider_spend_daily (day, provider, cost_usd, calls) VALUES (current_date, 'bing', 6, 1) ON CONFLICT (day, provider) DO UPDATE SET cost_usd = 6");
    await expect(assertProviderAllowed("bing", pool)).rejects.toMatchObject({ why: "cap" });
    await http.put("/api/admin/providers/bing").set(as(admin)).send({ capUsd: null });
    await assertProviderAllowed("bing", pool);
    await pool.query("DELETE FROM provider_spend_daily WHERE provider = 'bing'");
    expect(typeof reserveBudget).toBe("function"); expect(typeof settleBudget).toBe("function");
  });

  it("system, emails and dashboard return real data", async () => {
    const sys = (await http.get("/api/admin/system").set(as(admin))).body;
    expect(sys.database.sizeBytes).toBeGreaterThan(0);
    expect(sys.redis.usedMemoryBytes).toBe(1048576);
    expect(sys).toHaveProperty("release");
    await pool.query("INSERT INTO admin_settings (key, value) VALUES ('system_snapshot', $1) ON CONFLICT (key) DO UPDATE SET value = $1", [JSON.stringify({ containers: [{ name: "ddseo-api", cpu: "1%", mem: "100MiB" }], deploy: { result: "ok" } })]);
    expect((await http.get("/api/admin/system").set(as(admin))).body.containers[0].name).toBe("ddseo-api");
    await pool.query("DELETE FROM admin_settings WHERE key = 'system_snapshot'");
    expect((await http.get("/api/admin/emails/templates").set(as(admin))).body.length).toBeGreaterThanOrEqual(7);
    const to = `test-${randomUUID()}@test.local`;
    expect((await http.post("/api/admin/emails/test").set(as(admin)).send({ to: "bad" })).status).toBe(400);
    const t = await http.post("/api/admin/emails/test").set(as(admin)).send({ to });
    expect(t.status).toBe(200);
    const log = (await http.get(`/api/admin/emails?q=${encodeURIComponent(to)}`).set(as(admin))).body;
    expect(log).toHaveLength(1);
    expect(log[0]).not.toHaveProperty("body");
    const dash = (await http.get("/api/admin/dashboard").set(as(admin))).body;
    expect(dash.cards.signups30d).toBeGreaterThanOrEqual(4);
    expect(dash.cards.activeLicences).toBeGreaterThanOrEqual(1);
    expect(dash.charts.signups).toHaveLength(30);
    expect(dash.charts.signups.reduce((s: number, x: { n: number }) => s + x.n, 0)).toBeGreaterThanOrEqual(4);
    expect(dash.tables.latestSignups.length).toBeGreaterThan(0);
    expect(Object.keys(dash.cards)).toEqual(expect.arrayContaining(["providerSpendTodayUsd", "providerSpendMonthUsd", "errorRate7d", "requestsPending", "expiring14d"]));
  });

  it("internal accounts (smoke user) are excluded from stats, user list, workspaces and redemption history", async () => {
    const { clearAdminCache } = await import("./admin.service.js");
    const email = `smoke-${randomUUID()}@test.local`;
    const owner = new pg.Pool({ connectionString: process.env.DB_OWNER_URL });   // the runtime role can only read internal_accounts
    await owner.query("INSERT INTO internal_accounts (email, note) VALUES ($1, 'test') ON CONFLICT DO NOTHING", [email]);
    try {
      clearAdminCache();
      const before = (await http.get("/api/admin/dashboard").set(as(admin))).body.cards.signups30d;
      const wsBefore = (await http.get("/api/admin/workspaces").set(as(admin))).body.length;
      const sm = await mk(email);
      const smOrg = (await http.post("/api/orgs").set(as(sm)).send({ name: "Smoke Internal Org" })).body.id as string;
      clearAdminCache();
      const dash = (await http.get("/api/admin/dashboard").set(as(admin))).body;
      expect(dash.cards.signups30d).toBe(before);
      expect(dash.tables.latestSignups.map((u: { email: string }) => u.email)).not.toContain(email);
      expect((await http.get(`/api/admin/users?q=${encodeURIComponent(email)}`).set(as(admin))).body).toHaveLength(0);
      const ws = (await http.get("/api/admin/workspaces").set(as(admin))).body;
      expect(ws).toHaveLength(wsBefore);
      expect(ws.map((w: { orgId: string }) => w.orgId)).not.toContain(smOrg);
      // a normal user is still counted (negative control)
      const normal = await mk(`normal-${randomUUID()}@test.local`);
      clearAdminCache();
      expect((await http.get("/api/admin/dashboard").set(as(admin))).body.cards.signups30d).toBe(before + 1);
      expect((await http.get(`/api/admin/users?q=${encodeURIComponent(normal.email)}`).set(as(admin))).body).toHaveLength(1);
    } finally { await owner.query("DELETE FROM internal_accounts WHERE email = $1", [email]); await owner.end(); }
  });

  it("settings: typed values, banner is public, the flags are enforced, every change audited", async () => {
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "nope", value: true })).status).toBe(400);
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "maintenance", value: "yes" })).status).toBe(400);
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "banner_en", value: "<script>x</script>" })).status).toBe(400);
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "whatsapp_number", value: "call me" })).status).toBe(400);
    const n0 = await auditCount("setting.update");
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "banner_en", value: "Planned maintenance tonight" })).status).toBe(200);
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "banner_ar", value: "صيانة مجدولة الليلة" })).status).toBe(200);
    expect(await auditCount("setting.update")).toBe(n0 + 2);
    const { clearAdminCache } = await import("./admin.service.js");
    clearAdminCache();
    const pub = (await http.get("/api/site-config")).body;                       // public, no sign-in
    expect(pub).toMatchObject({ bannerEn: "Planned maintenance tonight", bannerAr: "صيانة مجدولة الليلة", signupOpen: true });
    expect(JSON.stringify(pub)).not.toMatch(/email|token|secret/i);
    await http.put("/api/admin/settings").set(as(admin)).send({ key: "banner_en", value: "" });
    await http.put("/api/admin/settings").set(as(admin)).send({ key: "banner_ar", value: "" });
    // enforcement: closed sign-up and paused free tools (restored in finally; the api suite runs files one at a time)
    try {
      await http.put("/api/admin/settings").set(as(admin)).send({ key: "signup_open", value: false });
      const su = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `closed-${randomUUID()}@test.local`, password: "correct-horse-battery", name: "x" });
      expect(su.status).toBe(403);
      await http.put("/api/admin/settings").set(as(admin)).send({ key: "free_tools_open", value: false });
      expect((await http.post("/api/public/audit").send({ url: "https://example.com" })).status).toBe(503);
    } finally {
      await http.put("/api/admin/settings").set(as(admin)).send({ key: "signup_open", value: true });
      await http.put("/api/admin/settings").set(as(admin)).send({ key: "free_tools_open", value: true });
    }
    const su2 = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `open-${randomUUID()}@test.local`, password: "correct-horse-battery", name: "x" });
    expect(su2.status).toBe(200);
  });

  it("audit log: filters, CSV export, append-only for the runtime role, every mutating action left a row", async () => {
    const all = (await http.get("/api/admin/audit?limit=500").set(as(admin))).body;
    const actions = new Set(all.map((r: { action: string }) => r.action));
    for (const a of ["admin.add", "user.disable", "user.enable", "user.revoke_sessions", "user.force_reset", "workspace.suspend", "workspace.unsuspend", "workspace.limits", "workspace.extend", "workspace.view_as", "licence.create", "licence.bind", "licence_request.approve", "licence_request.reject", "project.recrawl", "project.archive", "queue.pause", "queue.resume", "queue.job_retry", "provider.update", "email.test", "setting.update", "admin.remove"]) expect(actions.has(a), a).toBe(true);
    const row = all.find((r: { action: string }) => r.action === "user.disable");
    expect(row).toMatchObject({ actor_email: admin.email });
    expect(row.after).toMatchObject({ disabled: true });
    expect(row.before).toBeDefined();
    expect(typeof row.ip).toBe("string");
    const filtered = (await http.get(`/api/admin/audit?action=queue.&actor=${encodeURIComponent(admin.email.slice(0, 8))}`).set(as(admin))).body;
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((r: { action: string }) => r.action.startsWith("queue."))).toBe(true);
    expect((await http.get("/api/admin/audit?from=not-a-date").set(as(admin))).status).toBe(400);
    const csv = await http.get("/api/admin/audit.csv?action=provider.").set(as(admin));
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text.split("\n")[0]).toBe("id,at,actor_email,action,target,before,after,ip");
    // runtime role cannot rewrite history
    await expect(pool.query("UPDATE admin_audit_log SET action = 'x'")).rejects.toThrow(/permission denied/);
    await expect(pool.query("DELETE FROM admin_audit_log")).rejects.toThrow(/permission denied/);
  });

  it("admin requests are rate limited per admin", async () => {
    const { ADMIN_LIMITER } = await import("./admin.service.js");
    const flood = await mk(`flood-${randomUUID()}@test.local`);
    await pool.query("INSERT INTO admins (email) VALUES ($1)", [flood.email]);
    try {
      for (let i = 0; i < 120; i++) ADMIN_LIMITER.take(`w:${flood.id}`, 120, 60_000);
      const r = await http.put("/api/admin/settings").set(as(flood)).send({ key: "banner_en", value: "" });
      expect(r.status).toBe(429);
      expect((await http.get("/api/admin/me").set(as(flood))).status).toBe(200);   // reads keep their own bucket
    } finally { await pool.query("DELETE FROM admins WHERE email = $1", [flood.email]); }
  });

  it("manual approval mode holds verified public requests in the admin queue instead of issuing a key", async () => {
    const sent: { to: string; kind: string; body: string }[] = [];
    const app2 = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} }, queueAdmin: fake, publicDeps: { send: async (m) => { sent.push(m); return true; }, turnstile: async () => true } });
    await app2.init();
    const h2 = request(app2.getHttpServer());
    try {
      await http.put("/api/admin/settings").set(as(admin)).send({ key: "licence_requests_manual", value: true });
      const email = `man-${randomUUID().slice(0, 8)}@gmail.com`;
      expect((await h2.post("/api/public/licence-request").send({ email, company: "Manual Co", site: "https://manual.test", note: "please" })).status).toBe(201);
      const token = /token=([0-9a-f]{48})/.exec(sent[0]!.body)![1]!;
      const v = await h2.post("/api/public/licence-request/verify").send({ token });
      expect(v.status).toBe(200); expect(v.body).toEqual({ status: "pending_approval", email });
      expect(sent.some((m) => m.kind === "licence")).toBe(false);
      const q = (await http.get("/api/admin/requests?state=pending").set(as(admin))).body.find((x: { email: string }) => x.email === email);
      expect(q).toMatchObject({ company: "Manual Co", site: "https://manual.test", note: "please" });
      expect((await http.post(`/api/admin/requests/${q.id}/approve`).set(as(admin))).body.approved).toBe(true);
    } finally { await http.put("/api/admin/settings").set(as(admin)).send({ key: "licence_requests_manual", value: false }); await app2.close(); }
  });
  it("admin host: session cookie is host-only; with ADMIN_HOST set the admin API answers only on that host (404 elsewhere)", async () => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `host-${randomUUID().slice(0, 8)}@gmail.com`, password: "correct-horse-battery", name: "H" });
    const cookies = res.headers["set-cookie"] as unknown as string[];
    expect(cookies.length).toBeGreaterThan(0);
    expect(cookies.every((c) => !/;s*domain=/i.test(c))).toBe(true);        // no Domain attribute: never shared across ddotsseo.com and admin.ddotsseo.com
    const prev = process.env.ADMIN_HOST;
    process.env.ADMIN_HOST = "admin.ddotsseo.com";
    try {
      expect((await http.get("/api/admin/dashboard").set(as(admin)).set("Host", "ddotsseo.com")).status).toBe(404);
      expect((await http.get("/api/admin/dashboard").set(as(admin)).set("x-forwarded-host", "ddotsseo.com")).status).toBe(404);
      expect((await http.get("/api/admin/dashboard").set(as(admin)).set("x-forwarded-host", "admin.ddotsseo.com")).status).toBe(200);
      expect((await http.get("/api/admin/dashboard").set(as(plain)).set("x-forwarded-host", "admin.ddotsseo.com")).status).toBe(403);   // still needs admin rights
    } finally { if (prev === undefined) delete process.env.ADMIN_HOST; else process.env.ADMIN_HOST = prev; }
  });
  it("admin host without email provider: only admins in the table can sign up or sign in (generic error); main host unaffected; admin pages need 2FA", async () => {
    const prev = { h: process.env.ADMIN_HOST, r: process.env.RESEND_API_KEY, f: process.env.ADMIN_REQUIRE_2FA };
    process.env.ADMIN_HOST = "admin.ddotsseo.com"; delete process.env.RESEND_API_KEY; process.env.ADMIN_REQUIRE_2FA = "1";
    const onAdmin = (path: string, body: object) => http.post(path).set("Origin", ORIGIN).set("x-forwarded-host", "admin.ddotsseo.com").send(body);
    try {
      const PW = "correct-horse-battery", stranger = `stranger-${randomUUID().slice(0, 8)}@gmail.com`;
      const su = await onAdmin("/api/auth/sign-up/email", { email: stranger, password: PW, name: "S" });
      expect(su.status).toBe(401); expect(su.body.message).toBe("Invalid email or password.");
      expect((await pool.query("SELECT 1 FROM users WHERE email = $1", [stranger])).rowCount).toBe(0);
      const si = await onAdmin("/api/auth/sign-in/email", { email: plain.email, password: PW });   // real, existing non-admin account
      const si2 = await onAdmin("/api/auth/sign-in/email", { email: `nobody-${randomUUID().slice(0, 8)}@gmail.com`, password: PW });
      expect(si.status).toBe(401); expect(si.body).toEqual(si2.body);                              // no user enumeration
      const ok = await onAdmin("/api/auth/sign-in/email", { email: admin.email, password: "correct-horse-battery" });
      expect(ok.status).toBe(200);
      const ck = (ok.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
      const dash = await http.get("/api/admin/dashboard").set({ Cookie: ck, Origin: ORIGIN }).set("x-forwarded-host", "admin.ddotsseo.com");
      expect(dash.status).toBe(403); expect(dash.body.code).toBe("admin_2fa_required");           // no admin data before enrolment
      expect((await http.post("/api/auth/sign-in/email").set("Origin", ORIGIN).send({ email: plain.email, password: PW })).status).toBe(200);   // main host unaffected
    } finally {
      if (prev.h === undefined) delete process.env.ADMIN_HOST; else process.env.ADMIN_HOST = prev.h;
      if (prev.r !== undefined) process.env.RESEND_API_KEY = prev.r;
      process.env.ADMIN_REQUIRE_2FA = prev.f ?? "0";
    }
  });
});
