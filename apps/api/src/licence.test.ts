import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: licence keys (admin, redeem, expiry = read-only)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const BATCH = `launch-${randomUUID().slice(0, 8)}`;
  const adminEmail = `admin-${randomUUID()}@test.local`;
  const saved = process.env.ADMIN_EMAILS;
  const mk = async (email: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "u" });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: res.body.user.id as string, email };
  };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  let admin: Awaited<ReturnType<typeof mk>>, U: Awaited<ReturnType<typeof mk>>, other: Awaited<ReturnType<typeof mk>>, org: string;

  beforeAll(async () => {
    process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init();
    http = request(app.getHttpServer());
    admin = await mk(adminEmail);
    U = await mk(`lic-${randomUUID()}@acme-test.com`);
    other = await mk(`lic2-${randomUUID()}@test.local`);
    org = (await http.post("/api/orgs").set(as(U)).send({ name: "Lic Org" })).body.id;
  });
  afterAll(async () => { await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); process.env.ADMIN_EMAILS = saved; await app.close(); await pool.end(); });

  it("only listed admins can create or list licences", async () => {
    expect((await http.post("/api/admin/licences").set(as(U)).send({ count: 1 })).status).toBe(403);
    expect((await http.get("/api/admin/licences").set(as(other))).status).toBe(403);
    expect((await http.post("/api/admin/licences").send({ count: 1 })).status).toBe(403);
  });

  it("batch create returns plaintext once with CSV; list shows only hints", async () => {
    const r = await http.post("/api/admin/licences").set(as(admin)).send({ count: 3, batch: BATCH });
    expect(r.status).toBe(201);
    expect(r.body.keys).toHaveLength(3);
    expect(r.body.keys[0]).toMatch(/^DDSEO-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(r.body.csv.split("\n")).toHaveLength(4);
    const list = (await http.get(`/api/admin/licences?batch=${BATCH}`).set(as(admin))).body;
    expect(list).toHaveLength(3);
    expect(JSON.stringify(list)).not.toContain(r.body.keys[0]);
    expect((await pool.query("SELECT count(*)::int AS n FROM licences WHERE key_hash = $1", [r.body.keys[0]])).rows[0].n).toBe(0);   // stored hashed, not plain
  });

  it("redeem: owner only, single use, bound email/domain enforced, no key enumeration", async () => {
    const free = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    const bound = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1, email: "someone@else.com" })).body.keys[0];
    const dom = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1, domain: "other-company.com" })).body.keys[0];
    expect((await http.post("/api/licences/redeem").set(as(other)).send({ key: free, orgId: org })).status).toBe(403);       // not an owner of that org
    const bad = await http.post("/api/licences/redeem").set(as(U)).send({ key: "DDSEO-AAAA-BBBB-CCCC", orgId: org });
    expect(bad.status).toBe(400);
    expect((await http.post("/api/licences/redeem").set(as(U)).send({ key: bound, orgId: org })).body.message).toMatch(/another email/);
    expect((await http.post("/api/licences/redeem").set(as(U)).send({ key: dom, orgId: org })).body.message).toMatch(/another company domain/);
    const ok = await http.post("/api/licences/redeem").set(as(U)).send({ key: free.toLowerCase(), orgId: org });
    expect(ok.status).toBe(201);
    expect(ok.body.limits).toMatchObject({ projects: 3, trackedKeywords: 300 });
    expect(Math.round((new Date(ok.body.expiresAt).getTime() - Date.now()) / 86_400_000)).toBe(90);
    const again = await http.post("/api/licences/redeem").set(as(U)).send({ key: free, orgId: org });
    expect(again.body.message).toBe(bad.body.message);            // used key looks like an unknown key
    const st = (await http.get("/api/licence").set(as(U, org))).body;
    expect(st).toMatchObject({ state: "active", daysLeft: 90 });
  });

  it("no-workspace account: redeem with a workspace name creates the org only for a valid key (no empty org for a bad key)", async () => {
    const fresh = await mk(`nows-${randomUUID()}@acme-test.com`);
    expect((await http.get("/api/orgs").set(as(fresh))).body).toEqual([]);
    const bad = await http.post("/api/licences/redeem").set(as(fresh)).send({ key: "DDSEO-AAAA-BBBB-DDDD", orgName: "Nope" });
    expect(bad.status).toBe(400);
    expect((await http.get("/api/orgs").set(as(fresh))).body).toEqual([]);            // still no workspace
    const bound = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1, email: "someone@else.com" })).body.keys[0];
    expect((await http.post("/api/licences/redeem").set(as(fresh)).send({ key: bound, orgName: "Nope" })).status).toBe(400);
    expect((await http.get("/api/orgs").set(as(fresh))).body).toEqual([]);
    expect((await http.post("/api/licences/redeem").set(as(fresh)).send({ key: "DDSEO-AAAA-BBBB-DDDD", orgName: "  " })).status).toBe(400);
    const key = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    const ok = await http.post("/api/licences/redeem").set(as(fresh)).send({ key, orgName: "Fresh Co" });
    expect(ok.status).toBe(201);
    const orgs = (await http.get("/api/orgs").set(as(fresh))).body;
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toMatchObject({ name: "Fresh Co", role: "owner" });
    expect((await http.get("/api/licence").set(as(fresh, orgs[0].id))).body.state).toBe("active");
    // negative: another user cannot see or use that workspace
    expect((await http.get("/api/licence").set(as(other, orgs[0].id))).status).toBe(403);
  });

  it("an expired licence makes the workspace read-only; renewal request and admin extend restore it", async () => {
    expect((await http.post("/api/projects").set(as(U, org)).send({ name: "ok", rootUrl: "https://lic-ok.test/" })).status).toBe(201);
    await pool.query("UPDATE licences SET expires_at = now() - interval '1 day' WHERE redeemed_org = $1", [org]);
    const blocked = await http.post("/api/projects").set(as(U, org)).send({ name: "no", rootUrl: "https://lic-no.test/" });
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({ code: "licence_inactive" });
    expect((await http.get("/api/projects").set(as(U, org))).status).toBe(200);                   // reads still work
    expect((await http.get("/api/licence").set(as(U, org))).body.state).toBe("expired");
    expect((await http.post("/api/licence/request-renewal").set(as(U, org))).status).toBe(201);
    const row = (await http.get("/api/admin/licences").set(as(admin))).body.find((l: { redeemed_email: string }) => l.redeemed_email === U.email);
    expect(row.renewal_requested_at).not.toBeNull();
    expect((await http.post(`/api/admin/licences/${row.id}/extend`).set(as(admin)).send({ days: 30 })).status).toBe(201);
    expect((await http.post("/api/projects").set(as(U, org)).send({ name: "back", rootUrl: "https://lic-back.test/" })).status).toBe(201);
    await http.post(`/api/admin/licences/${row.id}/suspend`).set(as(admin));
    expect((await http.post("/api/projects").set(as(U, org)).send({ name: "susp", rootUrl: "https://lic-susp.test/" })).status).toBe(403);
    await http.post(`/api/admin/licences/${row.id}/revoke`).set(as(admin));
    expect((await http.get("/api/licence").set(as(U, org))).body.state).toBe("none");
  });

  it("usage limits: projects, keywords and prompts are capped while the licence is active; archiving frees a slot", async () => {
    const key = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    const o = (await http.post("/api/orgs").set(as(U)).send({ name: "Limits Org" })).body.id;
    expect((await http.post("/api/projects").set(as(U, o)).send({ name: "free1", rootUrl: "https://lim-free1.test/" })).status).toBe(201);   // no licence yet: unlimited
    expect((await http.post("/api/licences/redeem").set(as(U)).send({ key, orgId: o })).status).toBe(201);
    const ids: string[] = [];
    for (const n of ["b", "c"]) { const r = await http.post("/api/projects").set(as(U, o)).send({ name: n, rootUrl: `https://lim-${n}.test/` }); expect(r.status).toBe(201); ids.push(r.body.id); }
    const over = await http.post("/api/projects").set(as(U, o)).send({ name: "d", rootUrl: "https://lim-d.test/" });
    expect(over.status).toBe(403); expect(over.body).toMatchObject({ code: "limit_reached", kind: "projects", limit: 3, used: 3 });
    expect(over.body.message).not.toMatch(/403/);
    expect((await http.get("/api/licence").set(as(U, o))).body).toMatchObject({ enforced: true, usage: { projects: 3 } });
    await http.post(`/api/projects/${ids[0]}/archive`).set(as(U, o));
    expect((await http.post("/api/projects").set(as(U, o)).send({ name: "d", rootUrl: "https://lim-d.test/" })).status).toBe(201);
    const pid = ids[1]!;
    const many = Array.from({ length: 301 }, (_, i) => ({ text: `kw ${i}`, lang: "en" }));
    const kw = await http.post(`/api/projects/${pid}/keyword-sets`).set(as(U, o)).send({ name: "big", keywords: many });
    expect(kw.status).toBe(403); expect(kw.body).toMatchObject({ code: "limit_reached", kind: "trackedKeywords" });
    expect((await http.post(`/api/projects/${pid}/keyword-sets`).set(as(U, o)).send({ name: "ok", keywords: many.slice(0, 300) })).status).toBe(201);
    expect((await http.post(`/api/projects/${pid}/keyword-sets`).set(as(U, o)).send({ name: "one-more", keywords: [{ text: "x", lang: "en" }] })).status).toBe(403);
    const prompts = Array.from({ length: 51 }, (_, i) => `best thing ${i}`);
    const c = await http.post(`/api/projects/${pid}/cohorts`).set(as(U, o)).send({ name: "c", lang: "en", region: "AE", prompts, aliases: [{ alias: "Acme" }] });
    expect(c.status).toBe(403); expect(c.body).toMatchObject({ kind: "aiPrompts" });
    expect((await http.post(`/api/projects/${pid}/cohorts`).set(as(U, o)).send({ name: "c", lang: "en", region: "AE", prompts: prompts.slice(0, 50), aliases: [{ alias: "Acme" }] })).status).toBe(201);
    // another org's usage is not affected
    expect((await http.get("/api/licence").set(as(U, org))).body.usage.projects).not.toBe(3);
  });

  it("REQUIRE_LICENCE=1: a workspace without a licence is read-only", async () => {
    const org2 = (await http.post("/api/orgs").set(as(U)).send({ name: "No Lic" })).body.id;
    process.env.REQUIRE_LICENCE = "1";
    const r = await http.post("/api/projects").set(as(U, org2)).send({ name: "x", rootUrl: "https://x-req.test/" });
    delete process.env.REQUIRE_LICENCE;
    expect(r.status).toBe(403);
    expect((await http.post("/api/projects").set(as(U, org2)).send({ name: "x", rootUrl: "https://x-req.test/" })).status).toBe(201);
    void withTenant;
  });
  it("monthly crawled-pages limit: a crawl is capped to the remaining allowance and refused once the month is used up; other orgs are unaffected", async () => {
    const key = (await http.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    const o = (await http.post("/api/orgs").set(as(U)).send({ name: "Pages Org" })).body.id;
    expect((await http.post("/api/licences/redeem").set(as(U)).send({ key, orgId: o })).status).toBe(201);
    const proj = (await http.post("/api/projects").set(as(U, o)).send({ name: "pg", rootUrl: "https://pages-lim.test/" })).body.id;
    const fill = (n: number) => withTenant(o, (db) => db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled) VALUES ($1,$2,'r',10,1,'completed',$3)", [o, proj, n]), pool);
    await fill(1990);
    const capped = await http.post(`/api/projects/${proj}/crawl-runs`).set(as(U, o)).send({ maxPages: 200 });
    expect(capped.status).toBe(201);
    const maxPages = (await withTenant(o, (db) => db.query("SELECT max_pages FROM crawl_runs WHERE id = $1", [capped.body.id]), pool)).rows[0].max_pages;
    expect(maxPages).toBe(10);                                    // 2000 - 1990 remaining
    expect((await http.get("/api/licence").set(as(U, o))).body.usage.crawledPagesPerMonth).toBe(1990);
    await fill(10);
    const over = await http.post(`/api/projects/${proj}/crawl-runs`).set(as(U, o)).send({});
    expect(over.status).toBe(403);
    expect(over.body).toMatchObject({ code: "limit_reached", kind: "crawledPagesPerMonth", limit: 2000, used: 2000 });
    expect(over.body.message).not.toMatch(/403/);
    const other = (await http.post("/api/projects").set(as(U, org)).send({ name: "ok2", rootUrl: "https://pages-other.test/" }));
    expect(other.status).toBeLessThan(500);
  });
});
