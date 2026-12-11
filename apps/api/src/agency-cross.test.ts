import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: agency cross-client issues + bulk create (C4b)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const savedAdmin = process.env.ADMIN_EMAILS;
  const adminEmail = `c4b-admin-${randomUUID()}@test.local`;
  const noQ = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  const mk = async (l: string, email = `${l}-${randomUUID()}@c4b-test.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  let A: U, B: U, V: U, M: U, admin: U, orgA: string, orgB: string, c1: string, c2: string, c3: string, other: string;
  const finding = async (org: string, rule: string, affected: number) => withTenant(org, async (db) => {
    const proj = (await db.query<{ id: string }>("INSERT INTO projects (org_id, name, root_url) VALUES ($1,$2,$3) RETURNING id", [org, "p", `https://${randomUUID()}.test/`])).rows[0]!.id;
    const run = (await db.query<{ id: string }>("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled, finished_at) VALUES ($1,$2,'t',50,3,'completed',3, now()) RETURNING id", [org, proj])).rows[0]!.id;
    const f = (await db.query<{ id: string }>("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence, template_key) VALUES ($1,$2,$3,1,'high',1,$4,$5,$5,'{\"title\":\"Missing canonical\"}','product') RETURNING id", [org, proj, rule, affected, run])).rows[0]!.id;
    return f;
  }, pool);

  beforeAll(async () => {
    process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ } as never);
    await app.init(); h = request(app.getHttpServer());
    [A, B, V, M, admin] = [await mk("c4b-a"), await mk("c4b-b"), await mk("c4b-v"), await mk("c4b-m"), await mk("c4b-admin", adminEmail)];
    orgA = (await h.post("/api/orgs").set(as(A)).send({ name: "C4b Agency" })).body.id;
    orgB = (await h.post("/api/orgs").set(as(B)).send({ name: "C4b Other" })).body.id;
    const key = (await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    await h.post("/api/licences/redeem").set(as(A)).send({ key, orgId: orgA });
    [c1, c2, c3] = [];
    for (const n of ["Client One", "Client Two", "Client Three"]) {
      const r = (await h.post("/api/agency/clients").set(as(A, orgA)).send({ name: n })).body.orgId as string;
      if (!c1) c1 = r; else if (!c2) c2 = r; else c3 = r;
    }
    other = orgB;
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.id]), pool);
    await withTenant(c1, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'analyst')", [c1, M.id]), pool);
    await withTenant(c2, (db) => db.query("UPDATE memberships SET role = 'client_viewer' WHERE org_id = $1 AND user_id = $2", [c2, A.id]), pool);
  });
  afterAll(async () => {
    process.env.ADMIN_EMAILS = savedAdmin; if (!savedAdmin) delete process.env.ADMIN_EMAILS;
    await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); await app.close(); await pool.end();
  });

  it("groups one rule across clients; only the agency owner sees it", async () => {
    const f1 = await finding(c1, "canonical-missing-x", 10); await finding(c2, "canonical-missing-x", 5); await finding(c3, "canonical-missing-x", 7);
    await finding(other, "canonical-missing-x", 99);       // an unrelated workspace never appears
    const r = await h.get("/api/agency/cross-issues").set(as(A, orgA));
    expect(r.status).toBe(200);
    const g = r.body.issues.find((i: { ruleId: string }) => i.ruleId === "canonical-missing-x");
    expect(g).toMatchObject({ clientCount: 3, totalAffected: 22, title: "Missing canonical" });
    expect(g.clients.map((c: { orgId: string }) => c.orgId).sort()).toEqual([c1, c2, c3].sort());
    expect(g.clients.some((c: { orgId: string }) => c.orgId === other)).toBe(false);
    expect(g.guide.length).toBeGreaterThan(10);
    // state change flows through the trigger
    await withTenant(c1, (db) => db.query("UPDATE findings SET state = 'resolved' WHERE id = $1", [f1]), pool);
    expect((await h.get("/api/agency/cross-issues").set(as(A, orgA))).body.issues.find((i: { ruleId: string }) => i.ruleId === "canonical-missing-x").clientCount).toBe(2);
    await withTenant(c1, (db) => db.query("UPDATE findings SET state = 'open' WHERE id = $1", [f1]), pool);
    // not the agency owner: another user, a client_viewer of the agency, a client member, the client workspace itself
    expect((await h.get("/api/agency/cross-issues").set(as(B, orgB))).body.issues).toEqual([]);
    expect((await h.get("/api/agency/cross-issues").set(as(V, orgA))).body.issues).toEqual([]);
    expect((await h.get("/api/agency/cross-issues").set(as(M, c1))).body.issues).toEqual([]);
    expect((await h.get("/api/agency/cross-issues").set(as(A, c1))).body.issues).toEqual([]);
    expect((await h.get("/api/agency/cross-issues").set(as(B, orgA))).status).toBe(403);
    // the runtime role cannot read the directory table directly, nor call the function as someone else's agency
    await expect(pool.query("SELECT * FROM agency_finding_index LIMIT 1")).rejects.toThrow();
    expect((await pool.query("SELECT * FROM agency_cross_findings($1,$2)", [B.id, orgA])).rows).toEqual([]);
  });

  it("bulk create: per-client write path, role / foreign ids / duplicate guards, audit log", async () => {
    const ids = [c1, c2, c3];
    expect((await h.post("/api/agency/cross-issues/actions").set(as(V, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: ids })).status).toBe(403);
    expect((await h.post("/api/agency/cross-issues/actions").set(as(M, c1)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: [c1] })).status).toBe(403);
    expect((await h.post("/api/agency/cross-issues/actions").set(as(B, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: ids })).status).toBe(403);
    expect((await h.post("/api/agency/cross-issues/actions").set(as(A, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: [] })).status).toBe(400);
    // a foreign workspace id is rejected as a whole, nothing is written
    const bad = await h.post("/api/agency/cross-issues/actions").set(as(A, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: [c1, other] });
    expect(bad.status).toBe(404);
    expect((await withTenant(c1, (db) => db.query("SELECT 1 FROM actions"), pool)).rows).toHaveLength(0);
    const ok = await h.post("/api/agency/cross-issues/actions").set(as(A, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: ids });
    expect(ok.status).toBe(201);
    expect(ok.body.created).toBe(2);
    expect(ok.body.results.find((r: { orgId: string }) => r.orgId === c2)).toMatchObject({ status: "skipped", reason: "no_write_access" });
    for (const c of [c1, c3]) {
      const a = await withTenant(c, (db) => db.query("SELECT org_id, finding_id FROM actions"), pool);
      expect(a.rows).toHaveLength(1); expect(a.rows[0].org_id).toBe(c);
      expect((await withTenant(c, (db) => db.query("SELECT 1 FROM audit_events WHERE action = 'agency.bulk_action'"), pool)).rows).toHaveLength(1);
    }
    expect((await withTenant(c2, (db) => db.query("SELECT 1 FROM actions"), pool)).rows).toHaveLength(0);
    expect((await withTenant(orgA, (db) => db.query("SELECT detail FROM audit_events WHERE action = 'agency.bulk_create_actions'"), pool)).rows).toHaveLength(1);
    // running it again creates nothing new
    const again = await h.post("/api/agency/cross-issues/actions").set(as(A, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: [c1, c3] });
    expect(again.body.created).toBe(0);
    expect(again.body.results.every((r: { reason: string }) => r.reason === "action_exists")).toBe(true);
    // a suspended workspace is skipped
    await pool.query("INSERT INTO workspace_overrides (org_id, suspended) VALUES ($1, true) ON CONFLICT (org_id) DO UPDATE SET suspended = true", [c3]);
    await withTenant(c3, (db) => db.query("DELETE FROM actions"), pool);
    const s = await h.post("/api/agency/cross-issues/actions").set(as(A, orgA)).send({ ruleId: "canonical-missing-x", templateKey: "product", clientOrgIds: [c3] });
    expect(s.body.results[0]).toMatchObject({ status: "skipped", reason: "workspace_suspended" });
  });
});
