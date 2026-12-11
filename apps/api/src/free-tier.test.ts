import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: free tier, upgrade by licence key, verification, onboarding, share toggle", () => {
  const pool = new pg.Pool({ connectionString: url });
  const owner = new pg.Pool({ connectionString: process.env.DB_OWNER_URL ?? url });
  const savedAdmin = process.env.ADMIN_EMAILS, savedFree = process.env.FREE_TIER_LIMITS, savedDfs = [process.env.DFS_LOGIN, process.env.DFS_PASSWORD];
  const adminEmail = `ft-admin-${randomUUID()}@test.local`;
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  let html = "<html><head><title>Acme - Best Widgets</title></head><body>hi</body></html>";
  let txt: string[][] = [];
  const queued: unknown[] = [];
  const mk = async (email = `ft-${randomUUID()}@acme-test.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "u" });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const ws = async (u: U) => (await h.post("/api/account/workspace").set(as(u))).body.orgId as string;
  let admin: U;

  beforeAll(async () => {
    process.env.FREE_TIER_LIMITS = "1"; process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, {
      queue: { async enqueue(j) { queued.push(j); } }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue(j) { queued.push(j); } }, aiQueue: { async enqueue(j) { queued.push(j); } },
      publicDeps: { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, fetchHtml: async () => ({ status: 200, body: html }), resolveTxt: async () => txt, serpCompetitors: async (dom) => (dom === "nokey.test" ? null : ["rival-one.test", "www.rival-two.test", dom, "not a domain"]) },
    });
    await app.init(); h = request(app.getHttpServer());
    admin = await mk(adminEmail);
  });
  afterAll(async () => {
    process.env.FREE_TIER_LIMITS = savedFree ?? "0"; process.env.ADMIN_EMAILS = savedAdmin;
    process.env.DFS_LOGIN = savedDfs[0]; process.env.DFS_PASSWORD = savedDfs[1]; if (!savedDfs[0]) { delete process.env.DFS_LOGIN; delete process.env.DFS_PASSWORD; }
    await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); await app.close(); await pool.end(); await owner.end();
  });

  it("a signed-up account with no workspace gets a free one automatically, exactly once (also when asked twice at the same time)", async () => {
    const u = await mk();
    expect((await h.get("/api/orgs").set(as(u))).body).toHaveLength(0);
    const [a, b] = await Promise.all([h.post("/api/account/workspace").set(as(u)), h.post("/api/account/workspace").set(as(u))]);
    expect(a.body.orgId).toBe(b.body.orgId);
    expect(new Set([a.body.created, b.body.created])).toEqual(new Set([true, false]));
    const orgs = (await h.get("/api/orgs").set(as(u))).body;
    expect(orgs).toHaveLength(1); expect(orgs[0].role).toBe("owner");
    expect((await h.get("/api/plan").set(as(u, orgs[0].id))).body).toMatchObject({ tier: "free", upgrade: true });
    expect((await h.post("/api/account/workspace")).status).toBe(401);   // needs a session
  });

  it("one person cannot collect several free workspaces; a licensed one does not count", async () => {
    const u = await mk();
    const o = await ws(u);
    const second = await h.post("/api/orgs").set(as(u)).send({ name: "Second" });
    expect(second.status).toBe(403); expect(second.body).toMatchObject({ code: "limit_reached", kind: "workspaces", upgrade: true });
    const key = (await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    expect((await h.post("/api/licences/redeem").set(as(u)).send({ key, orgId: o })).status).toBe(201);
    expect((await h.post("/api/orgs").set(as(u)).send({ name: "Second" })).status).toBe(201);
  });

  it("free limits are enforced on the server: 1 project, 10 keywords, 10 prompts, 100 pages a month; nobody else is affected", async () => {
    const u = await mk(), v = await mk();
    const o = await ws(u), o2 = await ws(v);
    const p1 = await h.post("/api/projects").set(as(u, o)).send({ name: "one", rootUrl: "https://ft-one.test/" });
    expect(p1.status).toBe(201);
    const p2 = await h.post("/api/projects").set(as(u, o)).send({ name: "two", rootUrl: "https://ft-two.test/" });
    expect(p2.status).toBe(403); expect(p2.body).toMatchObject({ code: "limit_reached", kind: "projects", limit: 1, used: 1, tier: "free", upgrade: true });
    expect(p2.body.message).toMatch(/licence key/);
    expect((await h.post("/api/projects").set(as(v, o2)).send({ name: "other", rootUrl: "https://ft-other.test/" })).status).toBe(201);   // another workspace has its own allowance
    const pid = p1.body.id as string;
    const eleven = Array.from({ length: 11 }, (_, i) => ({ text: `kw ${i}`, lang: "en" }));
    const kw = await h.post(`/api/projects/${pid}/keyword-sets`).set(as(u, o)).send({ name: "k", keywords: eleven });
    expect(kw.status).toBe(403); expect(kw.body).toMatchObject({ kind: "trackedKeywords", limit: 10 });
    expect((await h.post(`/api/projects/${pid}/keyword-sets`).set(as(u, o)).send({ name: "k", keywords: eleven.slice(0, 10) })).status).toBe(201);
    const pr = (n: number) => Array.from({ length: n }, (_, i) => `best thing ${i}`);
    const co = (n: number) => h.post(`/api/projects/${pid}/cohorts`).set(as(u, o)).send({ name: "c", lang: "en", region: "AE", prompts: pr(n), aliases: [{ alias: "Acme" }] });
    expect((await co(11)).body).toMatchObject({ code: "limit_reached", kind: "aiPrompts", limit: 10 });
    expect((await co(10)).status).toBe(201);
    // crawl: a run is capped to the free 100 pages, and refused once the month is used up
    const run = await h.post(`/api/projects/${pid}/crawl-runs`).set(as(u, o)).send({ maxPages: 500 });
    expect(run.status).toBe(201);
    expect((await withTenant(o, (db) => db.query("SELECT max_pages FROM crawl_runs WHERE id = $1", [run.body.id]), pool)).rows[0].max_pages).toBe(100);
    await withTenant(o, (db) => db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled) VALUES ($1,$2,'r',10,1,'completed',100)", [o, pid]), pool);
    const over = await h.post(`/api/projects/${pid}/crawl-runs`).set(as(u, o)).send({});
    expect(over.status).toBe(403); expect(over.body).toMatchObject({ kind: "crawledPagesPerMonth", limit: 100 });
  });

  it("keyword lookups per day and AI prompt checks per week are counted, refused when used up, per workspace, and give a free workspace a small provider budget", async () => {
    process.env.DFS_LOGIN = "x"; process.env.DFS_PASSWORD = "y";
    const u = await mk(), v = await mk();
    const o = await ws(u), o2 = await ws(v);
    const pid = (await h.post("/api/projects").set(as(u, o)).send({ name: "rl", rootUrl: "https://ft-rl.test/" })).body.id as string;
    const pid2 = (await h.post("/api/projects").set(as(v, o2)).send({ name: "rl2", rootUrl: "https://ft-rl2.test/" })).body.id as string;
    const ks = Array.from({ length: 10 }, (_, i) => ({ text: `rank kw ${i}`, lang: "en" }));
    await h.post(`/api/projects/${pid}/keyword-sets`).set(as(u, o)).send({ name: "k", keywords: ks });
    await h.post(`/api/projects/${pid2}/keyword-sets`).set(as(v, o2)).send({ name: "k", keywords: ks.slice(0, 3) });
    expect((await h.post(`/api/projects/${pid}/rank-check`).set(as(u, o))).status).toBe(202);
    const again = await h.post(`/api/projects/${pid}/rank-check`).set(as(u, o));
    expect(again.status).toBe(403); expect(again.body).toMatchObject({ code: "limit_reached", kind: "keywordLookupsPerDay", limit: 10, used: 10 });
    expect((await h.post(`/api/projects/${pid2}/rank-check`).set(as(v, o2))).status).toBe(202);   // the other workspace is unaffected
    const plan = (await h.get("/api/plan").set(as(u, o))).body;
    expect(plan.meters.find((m: { kind: string }) => m.kind === "keywordLookupsPerDay")).toMatchObject({ used: 10, limit: 10, remaining: 0 });
    // old lookups fall out of the 24 h window
    await withTenant(o, (db) => db.query("UPDATE usage_events SET created_at = now() - interval '2 days'"), owner);
    expect((await h.post(`/api/projects/${pid}/rank-check`).set(as(u, o))).status).toBe(202);
    // AI prompt checks: 10 a week
    const cid = (await h.post(`/api/projects/${pid}/cohorts`).set(as(u, o)).send({ name: "c", lang: "en", region: "AE", prompts: Array.from({ length: 10 }, (_, i) => `q ${i}`), aliases: [{ alias: "Acme" }] })).body.id as string;
    expect((await h.post(`/api/cohorts/${cid}/collect`).set(as(u, o))).status).toBe(202);
    const ai = await h.post(`/api/cohorts/${cid}/collect`).set(as(u, o));
    expect(ai.status).toBe(403); expect(ai.body).toMatchObject({ kind: "aiPromptRunsPerWeek", limit: 10 });
    const budget = (await withTenant(o, (db) => db.query("SELECT cap_units::float AS cap FROM budgets WHERE org_id = $1", [o]), pool)).rows[0];
    expect(budget.cap).toBeCloseTo(1.36, 1);   // AED 5 free provider spend
    // tenant isolation of the usage ledger: workspace B sees none of A's events, and cannot write rows for A
    expect((await withTenant(o2, (db) => db.query("SELECT count(*)::int AS n FROM usage_events WHERE org_id = $1", [o]), pool)).rows[0].n).toBe(0);
    await expect(withTenant(o2, (db) => db.query("INSERT INTO usage_events (org_id, kind, units) VALUES ($1,'keywordLookup',1)", [o]), pool)).rejects.toThrow();
  });

  it("a licence key upgrades the workspace to Growth in place (never a gate); existing licensed workspaces keep their entitlements; expiry stays read-only", async () => {
    const u = await mk();
    const o = await ws(u);
    expect((await h.post("/api/projects").set(as(u, o)).send({ name: "a", rootUrl: "https://up-a.test/" })).status).toBe(201);
    expect((await h.post("/api/projects").set(as(u, o)).send({ name: "b", rootUrl: "https://up-b.test/" })).status).toBe(403);
    const key = (await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    expect((await h.post("/api/licences/redeem").set(as(u)).send({ key, orgId: o })).status).toBe(201);
    expect((await h.get("/api/plan").set(as(u, o))).body).toMatchObject({ tier: "growth", upgrade: false });
    expect((await h.get("/api/licence").set(as(u, o))).body).toMatchObject({ state: "active", tier: "growth", limits: { projects: 3, crawledPagesPerMonth: 2000, trackedKeywords: 300, aiPrompts: 50 } });
    for (const n of ["b", "c"]) expect((await h.post("/api/projects").set(as(u, o)).send({ name: n, rootUrl: `https://up-${n}.test/` })).status).toBe(201);
    expect((await h.post("/api/projects").set(as(u, o)).send({ name: "d", rootUrl: "https://up-d.test/" })).body).toMatchObject({ kind: "projects", limit: 3, tier: "growth" });
    // a non-owner cannot upgrade someone else's workspace
    const w = await mk();
    expect((await h.post("/api/licences/redeem").set(as(w)).send({ key: (await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0], orgId: o })).status).toBe(403);
    await owner.query("UPDATE licences SET expires_at = now() - interval '1 day' WHERE redeemed_org = $1", [o]);
    expect((await h.post("/api/projects").set(as(u, o)).send({ name: "e", rootUrl: "https://up-e.test/" })).body).toMatchObject({ code: "licence_inactive" });
    expect((await h.get("/api/projects").set(as(u, o))).status).toBe(200);
  });

  it("internal accounts (the Smoke user) are not limited", async () => {
    const email = `smoke-int-${randomUUID()}@test.local`;
    const u = await mk(email);
    await owner.query("INSERT INTO internal_accounts (email, note) VALUES ($1,'test')", [email]);
    const o = await ws(u);
    try {
      for (const n of ["a", "b", "c", "d"]) expect((await h.post("/api/projects").set(as(u, o)).send({ name: n, rootUrl: `https://int-${n}.test/` })).status).toBe(201);
      expect((await h.get("/api/plan").set(as(u, o))).body).toMatchObject({ unlimited: true });
    } finally { await owner.query("DELETE FROM internal_accounts WHERE email = $1", [email]); }
  });

  it("site verification unlocks a larger free crawl: meta tag and DNS TXT checked against the real token; wrong tokens, viewers and other workspaces are refused", async () => {
    const u = await mk(), x = await mk();
    const o = await ws(u), ox = await ws(x);
    const pid = (await h.post("/api/projects").set(as(u, o)).send({ name: "v", rootUrl: "https://verify-me.test/" })).body.id as string;
    const info = (await h.get(`/api/projects/${pid}/verification`).set(as(u, o))).body;
    expect(info).toMatchObject({ verified: false, unlocks: 500 }); expect(info.metaTag).toContain("ddseo-site-verification");
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "meta" })).body).toMatchObject({ verified: false, reason: "tag_missing" });
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "dns" })).body).toMatchObject({ verified: false, reason: "txt_missing" });
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "gsc" })).body).toMatchObject({ verified: false, reason: "gsc_not_connected" });
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "x" })).status).toBe(400);
    // cross-tenant: another workspace cannot read or verify this project
    expect((await h.get(`/api/projects/${pid}/verification`).set(as(x, ox))).status).toBe(404);
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(x, ox)).send({ method: "meta" })).status).toBe(404);
    expect((await h.get(`/api/projects/${pid}/verification`).set(as(x, o))).status).toBe(403);   // not a member of o
    html = `<html><head>${info.metaTag}</head></html>`;
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "meta" })).body).toMatchObject({ verified: true, method: "meta" });
    html = "<html></html>";
    const plan = (await h.get("/api/plan").set(as(u, o))).body;
    expect(plan).toMatchObject({ verified: true }); expect(plan.meters.find((m: { kind: string }) => m.kind === "crawledPagesPerMonth").limit).toBe(500);
    const run = await h.post(`/api/projects/${pid}/crawl-runs`).set(as(u, o)).send({ maxPages: 900 });
    expect((await withTenant(o, (db) => db.query("SELECT max_pages FROM crawl_runs WHERE id = $1", [run.body.id]), pool)).rows[0].max_pages).toBe(500);
    await withTenant(o, (db) => db.query("UPDATE projects SET verified_at = NULL, verified_method = NULL WHERE id = $1", [pid]), pool);
    txt = [["ddseo-verify=wrong"]];
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "dns" })).body.verified).toBe(false);
    txt = [[info.txtValue]];
    expect((await h.post(`/api/projects/${pid}/verification/check`).set(as(u, o)).send({ method: "dns" })).body).toMatchObject({ verified: true, method: "dns" });
    txt = [];
  });

  it("3-question onboarding: detect, suggest, finish (creates everything within the plan, starts the crawl, never half-fails); other workspaces see none of it", async () => {
    const u = await mk(), x = await mk();
    const o = await ws(u), ox = await ws(x);
    html = "<html><head><title>Acme - Best Widgets</title></head><body>hi</body></html>";
    const det = (await h.post("/api/onboarding/detect").set(as(u, o)).send({ site: "https://www.acme-onboard.ae/", locale: "en" })).body;
    expect(det).toMatchObject({ host: "acme-onboard.ae", brand: "Best Widgets", country: "AE", reachable: true, competitorsNeedKey: false });
    expect(det.competitors).toEqual(["rival-one.test", "rival-two.test"]);                        // own domain and junk removed, www stripped
    expect((await h.post("/api/onboarding/detect").set(as(u, o)).send({ site: "nokey.test" })).body).toMatchObject({ competitors: [], competitorsNeedKey: true });
    expect((await h.post("/api/onboarding/detect").set(as(u, o)).send({ site: "not a site" })).status).toBe(400);
    const sug = (await h.post("/api/onboarding/suggest").set(as(u, o)).send({ brand: "Acme", topics: ["crm software", "invoicing", "payroll", "hr", "tax", "ignored"], locale: "en" })).body;
    expect(sug.prompts.length).toBeLessThanOrEqual(10); expect(sug.keywords.length).toBeLessThanOrEqual(10);
    expect((await h.post("/api/onboarding/suggest").set(as(u, o)).send({ topics: [] })).status).toBe(400);
    const many = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p} ${i}`);
    const fin = await h.post("/api/onboarding/finish").set(as(u, o)).send({ site: "acme-onboard.ae", brand: "Acme", country: "AE", lang: "en", competitors: ["rival-one.test", "rival-two.test", "rival-three.test", "rival-four.test"], prompts: many("best crm", 12), keywords: many("crm kw", 12) });
    expect(fin.status).toBe(201);
    expect(fin.body).toMatchObject({ existing: false, competitors: 3, truncated: { keywords: 2, prompts: 2 } });   // free plan room is 10 and 10
    expect(fin.body.runId).toBeTruthy(); expect(["queued", "needs_key"]).toContain(fin.body.aiCheck);
    const pid = fin.body.projectId as string;
    const ck = (await h.get(`/api/projects/${pid}/onboarding-checklist`).set(as(u, o))).body;
    expect(ck).toMatchObject({ total: 6, done: 3 }); expect(ck.steps.find((s: { id: string }) => s.id === "audit").done).toBe(false);   // the crawl has not completed yet
    expect((await h.get(`/api/projects/${pid}/tools`).set(as(u, o))).body).toMatchObject({ audit: { state: "setup" }, rank: { state: "ready", tracked: 10 }, ai: { state: "waiting" }, backlinks: { state: "setup" }, local: { state: "setup" } });
    // again with the same site: reuses the project instead of failing
    expect((await h.post("/api/onboarding/finish").set(as(u, o)).send({ site: "acme-onboard.ae", competitors: [], prompts: [], keywords: [] })).body).toMatchObject({ existing: true, projectId: pid });
    // cross-tenant
    expect((await h.get(`/api/projects/${pid}/onboarding-checklist`).set(as(x, ox))).status).toBe(404);
    expect((await h.get(`/api/projects/${pid}/tools`).set(as(x, ox))).status).toBe(404);
    expect((await h.post("/api/onboarding/finish").set(as(x, o)).send({ site: "evil.test" })).status).toBe(403);
    expect((await h.post("/api/onboarding/detect").send({ site: "x.test" })).status).toBe(401);
  });

  it("competitors: add, list, remove; own domain, duplicates, junk and a sixth are refused; other workspaces see and remove nothing", async () => {
    const u = await mk(), x = await mk();
    const o = await ws(u), ox = await ws(x);
    const pid = (await h.post("/api/projects").set(as(u, o)).send({ name: "cp", rootUrl: "https://comp-own.test/" })).body.id as string;
    const add = (d: string) => h.post(`/api/projects/${pid}/competitors`).set(as(u, o)).send({ domain: d });
    const first = await add("https://www.rival.test/path");
    expect(first.status).toBe(201); expect(first.body.domain).toBe("rival.test");
    expect((await add("rival.test")).status).toBe(409);
    expect((await add("comp-own.test")).status).toBe(400);
    expect((await add("not a domain")).status).toBe(400);
    for (const n of [2, 3, 4, 5]) expect((await add(`r${n}.test`)).status).toBe(201);
    expect((await add("r6.test")).status).toBe(400);
    expect((await h.get(`/api/projects/${pid}/competitors`).set(as(u, o))).body).toHaveLength(5);
    expect((await h.get(`/api/projects/${pid}/competitors`).set(as(x, ox))).status).toBe(404);
    expect((await h.post(`/api/competitors/${first.body.id}/remove`).set(as(x, ox))).status).toBe(404);
    expect((await h.post(`/api/competitors/${first.body.id}/remove`).set(as(u, o))).status).toBe(200);
    expect((await h.get(`/api/projects/${pid}/competitors`).set(as(u, o))).body).toHaveLength(4);
  });

  it("dashboard share link: toggle on/off, expiring, read-only, one active link, other workspaces cannot see or revoke it", async () => {
    const u = await mk(), x = await mk();
    const o = await ws(u), ox = await ws(x);
    const pid = (await h.post("/api/projects").set(as(u, o)).send({ name: "share", rootUrl: "https://share-me.test/" })).body.id as string;
    expect((await h.get(`/api/projects/${pid}/report-share`).set(as(u, o))).body).toMatchObject({ active: false, expiresAt: null });
    const a = await h.post(`/api/projects/${pid}/report-share`).set(as(u, o)).send({ days: 7 });
    expect(a.status).toBe(201);
    const st = (await h.get(`/api/projects/${pid}/report-share`).set(as(u, o))).body;
    expect(st.active).toBe(true); expect(Math.round((new Date(st.expiresAt).getTime() - Date.now()) / 86_400_000)).toBe(7);
    expect((await h.get(`/api/public/shared/${a.body.token}`)).status).toBe(200);
    expect((await h.post(`/api/public/shared/${a.body.token}`).send({})).status).toBe(404);   // read-only: no write route
    const b = await h.post(`/api/projects/${pid}/report-share`).set(as(u, o)).send({});
    expect((await h.get(`/api/public/shared/${a.body.token}`)).status).toBe(404);   // the new link replaced the old one
    expect((await h.get(`/api/public/shared/${b.body.token}`)).status).toBe(200);
    expect((await h.get(`/api/projects/${pid}/report-share`).set(as(x, ox))).status).toBe(404);
    expect((await h.delete(`/api/projects/${pid}/report-share`).set(as(x, ox))).body.revoked ?? 0).toBe(0);
    expect((await h.get(`/api/public/shared/${b.body.token}`)).status).toBe(200);
    expect((await h.delete(`/api/projects/${pid}/report-share`).set(as(u, o))).body.revoked).toBe(1);
    expect((await h.get(`/api/public/shared/${b.body.token}`)).status).toBe(404);
    expect((await h.get(`/api/projects/${pid}/report-share`).set(as(u, o))).body.active).toBe(false);
  });
});
