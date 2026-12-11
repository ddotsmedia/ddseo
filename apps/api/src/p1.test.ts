import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import { sendInstantAlerts } from "./alerts.js";
import { sendWeeklyDigests } from "./digest.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: post-launch P1 (team, agency, alerts, quick wins, merge planner, brand voice)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const owner = new pg.Pool({ connectionString: process.env.DB_OWNER_URL ?? url });
  const savedAdmin = process.env.ADMIN_EMAILS;
  const adminEmail = `p1-admin-${randomUUID()}@test.local`;
  const mails: { to: string; kind: string; subject: string; body: string }[] = [];
  const noQ = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  const mk = async (l: string, email = `${l}-${randomUUID()}@p1-test.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: U, name: string) => (await h.post("/api/orgs").set(as(u)).send({ name })).body.id as string;
  const mkProject = async (u: U, org: string, root: string) => (await h.post("/api/projects").set(as(u, org)).send({ name: root, rootUrl: `https://${root}/` })).body.id as string;
  let A: U, B: U, V: U, admin: U, orgA: string, orgB: string, projA: string, projB: string;

  beforeAll(async () => {
    process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { send: async (m) => { mails.push(m); return true; }, guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0 } });
    await app.init(); h = request(app.getHttpServer());
    [A, B, V, admin] = [await mk("p1-a"), await mk("p1-b"), await mk("p1-v"), await mk("p1-admin", adminEmail)];
    orgA = await mkOrg(A, "P1 A"); orgB = await mkOrg(B, "P1 B");
    projA = await mkProject(A, orgA, "a-p1.test"); projB = await mkProject(B, orgB, "b-p1.test");
  });
  afterAll(async () => {
    process.env.ADMIN_EMAILS = savedAdmin; if (!savedAdmin) delete process.env.ADMIN_EMAILS;
    await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); await app.close(); await pool.end(); await owner.end();
  });

  // ------------------------------------------------------------------ team
  it("team: invite by email with a role, pending list, accept only with the invited address, role limits, remove", async () => {
    const inv = await h.post("/api/team/invites").set(as(A, orgA)).send({ email: V.email.toUpperCase(), role: "client_viewer", locale: "en" });
    expect(inv.status).toBe(201);
    expect(inv.body).toMatchObject({ email: V.email, role: "client_viewer", emailStatus: "sent" });
    expect(mails.some((m) => m.to === V.email && m.kind === "team_invite" && m.body.includes("/en/accept-invite?token="))).toBe(true);
    const token = String(inv.body.acceptPath).split("token=")[1]!;
    const t0 = (await h.get("/api/team").set(as(A, orgA))).body;
    expect(t0.members).toHaveLength(1); expect(t0.invites.map((i: { email: string }) => i.email)).toEqual([V.email]); expect(t0.canManage).toBe(true);
    // checklist now counts the team step
    expect((await h.get(`/api/projects/${projA}/onboarding-checklist`).set(as(A, orgA))).body).toMatchObject({ total: 6 });
    // wrong account cannot accept; unknown token is a 404
    expect((await h.post(`/api/team/invite/${token}/accept`).set(as(B))).status).toBe(403);
    expect((await h.get(`/api/team/invite/${token}`).set(as(B))).body).toMatchObject({ matches: false, workspace: "P1 A", role: "client_viewer" });
    expect((await h.post(`/api/team/invite/${"x".repeat(32)}/accept`).set(as(V))).status).toBe(404);
    expect((await h.post(`/api/team/invite/${token}/accept`)).status).toBe(401);
    // the right account joins
    expect((await h.post(`/api/team/invite/${token}/accept`).set(as(V))).status).toBe(200);
    expect((await h.post(`/api/team/invite/${token}/accept`).set(as(V))).status).toBe(404);   // single use
    const t1 = (await h.get("/api/team").set(as(V, orgA))).body;
    expect(t1.members.map((m: { role: string }) => m.role)).toEqual(["owner", "client_viewer"]); expect(t1.invites).toHaveLength(0); expect(t1.canManage).toBe(false);
    // a viewer cannot invite, change roles or remove; an owner cannot be removed
    expect((await h.post("/api/team/invites").set(as(V, orgA)).send({ email: "x@y.com", role: "analyst" })).status).toBe(403);
    expect((await h.patch(`/api/team/members/${A.id}`).set(as(V, orgA)).send({ role: "analyst" })).status).toBe(403);
    expect((await h.delete(`/api/team/members/${A.id}`).set(as(A, orgA))).status).toBe(403);
    // viewer is read-only on write endpoints
    expect((await h.post("/api/projects").set(as(V, orgA)).send({ name: "x", rootUrl: "https://v-p1.test/" })).status).toBe(403);
    // role change and removal by the owner; already-member and bad input
    expect((await h.post("/api/team/invites").set(as(A, orgA)).send({ email: V.email, role: "analyst" })).status).toBe(409);
    expect((await h.post("/api/team/invites").set(as(A, orgA)).send({ email: "not-an-email", role: "analyst" })).status).toBe(400);
    expect((await h.post("/api/team/invites").set(as(A, orgA)).send({ email: "z@p1-test.com", role: "owner" })).status).toBe(400);
    expect((await h.patch(`/api/team/members/${V.id}`).set(as(A, orgA)).send({ role: "analyst" })).body).toMatchObject({ role: "analyst" });
    expect((await h.delete(`/api/team/members/${V.id}`).set(as(A, orgA))).status).toBe(200);
    expect((await h.get("/api/team").set(as(V, orgA))).status).toBe(403);   // no longer a member
  });

  it("team: revoke, expiry, and cross-tenant isolation", async () => {
    const inv = await h.post("/api/team/invites").set(as(A, orgA)).send({ email: V.email, role: "analyst" });
    const token = String(inv.body.acceptPath).split("token=")[1]!;
    // another workspace's owner can neither see nor revoke it
    expect((await h.get("/api/team").set(as(B, orgB))).body.invites).toHaveLength(0);
    expect((await h.delete(`/api/team/invites/${inv.body.id}`).set(as(B, orgB))).status).toBe(404);
    expect((await h.delete(`/api/team/invites/${inv.body.id}`).set(as(B, orgA))).status).toBe(403);   // not a member of A
    // expired invite
    await owner.query("UPDATE team_invite_index SET expires_at = now() - interval '1 minute' WHERE invite_id = $1", [inv.body.id]);
    expect((await h.get(`/api/team/invite/${token}`).set(as(V))).status).toBe(404);
    // revoke removes it for good
    const inv2 = await h.post("/api/team/invites").set(as(A, orgA)).send({ email: V.email, role: "analyst" });
    expect((await h.delete(`/api/team/invites/${inv2.body.id}`).set(as(A, orgA))).status).toBe(200);
    expect((await h.get(`/api/team/invite/${String(inv2.body.acceptPath).split("token=")[1]}`).set(as(V))).status).toBe(404);
    expect((await h.get("/api/team").set(as(A, orgA))).body.invites).toHaveLength(0);
  });

  // ------------------------------------------------------------------ agency
  it("agency: client workspaces need a licence, inherit it, stay isolated, and carry the agency's white label", async () => {
    expect((await h.get("/api/agency").set(as(A, orgA))).body).toMatchObject({ eligible: false, clients: [] });
    expect((await h.post("/api/agency/clients").set(as(A, orgA)).send({ name: "Client One" })).body).toMatchObject({ code: "licence_required" });
    const key = (await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0];
    expect((await h.post("/api/licences/redeem").set(as(A)).send({ key, orgId: orgA })).status).toBe(201);
    expect((await h.get("/api/agency").set(as(A, orgA))).body).toMatchObject({ eligible: true, max: 10 });
    const c = await h.post("/api/agency/clients").set(as(A, orgA)).send({ name: "Client One" });
    expect(c.status).toBe(201);
    const clientOrg = c.body.orgId as string;
    expect((await h.get("/api/orgs").set(as(A))).body.map((o: { id: string }) => o.id)).toContain(clientOrg);   // shows in the workspace switcher
    expect((await h.get("/api/agency").set(as(A, clientOrg))).body).toMatchObject({ eligible: false, clientOf: orgA });
    expect((await h.post("/api/agency/clients").set(as(A, clientOrg)).send({ name: "Nested" })).status).toBe(403);
    // the client workspace runs on the agency licence (not read-only, not the free plan)
    expect((await h.get("/api/plan").set(as(A, clientOrg))).body).toMatchObject({ tier: "growth" });
    // isolation: another user sees no clients and cannot touch them
    expect((await h.get("/api/agency").set(as(B, orgB))).body.clients).toEqual([]);
    expect((await h.get("/api/agency").set(as(B, orgA))).status).toBe(403);
    expect((await h.post(`/api/agency/clients/${c.body.id}/detach`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get("/api/projects").set(as(B, clientOrg))).status).toBe(403);
    // white label: validation, then the client report and share link carry the agency's name and colour
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect((await h.put("/api/agency/brand").set(as(A, orgA)).send({ name: "Acme Agency", colour: "red" })).status).toBe(400);
    expect((await h.put("/api/agency/brand").set(as(A, orgA)).send({ name: "Acme Agency", colour: "#112233", logo: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" })).status).toBe(400);
    expect((await h.put("/api/agency/brand").set(as(A, orgA)).send({ name: "Acme Agency", colour: "#112233", logo: png })).status).toBe(200);
    expect((await h.put("/api/agency/brand").set(as(A, clientOrg)).send({ name: "Mine", colour: "#112233" })).status).toBe(403);
    const cp = (await h.post("/api/projects").set(as(A, clientOrg)).send({ name: "client site", rootUrl: "https://client-p1.test/" })).body.id as string;
    const rep = await h.get(`/api/projects/${cp}/white-label-report?lang=en`).set(as(A, clientOrg));
    expect(rep.status).toBe(200); expect(rep.text).toContain("Acme Agency"); expect(rep.text).toContain("#112233"); expect(rep.text).toContain(png);
    expect(rep.headers["content-security-policy"]).toContain("default-src 'none'");
    expect((await h.get(`/api/projects/${cp}/white-label-report`).set(as(B, orgB))).status).toBe(404);
    const share = (await h.post(`/api/projects/${cp}/report-share`).set(as(A, clientOrg)).send({ days: 7 })).body;
    expect((await h.get(`/api/public/shared/${share.token}`)).body.brand).toMatchObject({ name: "Acme Agency", colour: "#112233" });
    // a workspace with no agency has no brand
    const sp = (await h.post(`/api/projects/${projB}/report-share`).set(as(B, orgB)).send({})).body;
    expect((await h.get(`/api/public/shared/${sp.token}`)).body.brand).toBeNull();
    // detach: the client keeps its data and becomes an ordinary workspace
    expect((await h.post(`/api/agency/clients/${c.body.id}/detach`).set(as(A, orgA))).status).toBe(201);
    expect((await h.get("/api/agency").set(as(A, clientOrg))).body.clientOf).toBeNull();
  });

  // ------------------------------------------------------------------ alerts
  it("alerts: instant alerts for new critical findings and big rank / AI drops, WhatsApp via outbox, weekly digest extras, per-user settings", async () => {
    const O = await mk("p1-alert"); const org = await mkOrg(O, "P1 Alerts"); const proj = await mkProject(O, org, `alerts-${randomUUID().slice(0, 8)}.test`);
    const digits = String(Math.floor(10_000_000 + Math.random() * 89_999_999)), phone = `+9715${digits}`;
    const t = (fn: (db: import("@ddseo/db").Db) => Promise<unknown>) => withTenant(org, fn, pool);
    const now = new Date("2026-12-15T10:00:00Z");
    const [run1, run2] = await t(async (db) => {
      const ins = async (at: string) => (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at, created_at) VALUES ($1,$2,'v1',10,2,'completed',$3,$3) RETURNING id", [org, proj, at])).rows[0].id as string;
      return [await ins("2026-12-01T10:00:00Z"), await ins("2026-12-14T10:00:00Z")];
    }) as string[];
    await t(async (db) => {
      const f = async (rule: string, sev: string, run: string, title: string) => db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,$3,1,$4,'/',0.9,3,$5,$5,$6)", [org, proj, rule, sev, run, JSON.stringify({ title })]);
      await f("robots-blocks-all", "critical", run1, "Old critical (first crawl)");      // found by the first crawl: not "new"
      await f("canonical-broken", "critical", run2, "New critical thing");
      await f("title-missing", "high", run2, "A high one");
      const rank = (kw: string, r: number | null, at: string) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank',$3,'observed','dataforseo','provider_serp',$4,'ok',$5)", [org, proj, kw, at, JSON.stringify({ rank: r, url: r ? "https://alerts-p1.test/p" : null, items: [] })]);
      await rank("crm software", 4, "2026-12-08T00:00:00Z"); await rank("crm software", 16, "2026-12-14T00:00:00Z");   // dropped 12 places
      await rank("invoicing", 6, "2026-12-08T00:00:00Z"); await rank("invoicing", 7, "2026-12-14T00:00:00Z");       // small move: no alert
      const co = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, lang, region, collection_policy) VALUES ($1,$2,'c','en','AE','{}') RETURNING id", [org, proj])).rows[0].id as string;
      const pr = (await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,'best crm','customer') RETURNING id", [org, co])).rows[0].id as string;
      const ans = (at: string, mentions: boolean) => db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, extraction) VALUES ($1,$2,$3,$4,'claude','ai_interface','ok',1,$5,'x',$6)", [org, proj, co, pr, at, JSON.stringify({ mentionsBrand: mentions, mentions: [], citedDomains: [], extractor: "rules-v1" })]);
      for (let i = 0; i < 8; i++) await ans("2026-12-11T00:00:00Z", i < 6);    // this week: 75%
      for (let i = 0; i < 8; i++) await ans("2026-12-04T00:00:00Z", true);       // week before: 100% -> -25 points
      void run1;
    });
    // settings: validation, then WhatsApp on
    expect((await h.put("/api/account/alerts").set(as(O)).send({ whatsappNumber: "0501234567" })).status).toBe(400);
    expect((await h.put("/api/account/alerts").set(as(O)).send({ whatsappNumber: `+971 5 ${digits}`, whatsappOn: true })).body).toMatchObject({ whatsappNumber: phone, whatsappOn: true, instantCritical: true, whatsappAvailable: false });
    expect((await h.get("/api/account/alerts")).status).toBe(401);
    const wa: { to: string; text: string }[] = [];
    const mine = () => mails.filter((m) => m.to === O.email && m.kind === "instant_alert");
    mails.length = 0;
    await sendInstantAlerts(pool, { now, send: async (m) => { mails.push(m); return true; }, sendWa: async (m) => { wa.push(m); return true; } });
    const subs = mine().map((m) => m.subject);
    expect(subs).toHaveLength(3);
    expect(subs.some((s) => /critical/i.test(s))).toBe(true); expect(subs.some((s) => /ranking drop/i.test(s))).toBe(true); expect(subs.some((s) => /AI answers/i.test(s))).toBe(true);
    expect(mine().find((m) => /critical/i.test(m.subject))!.body).toContain("New critical thing");
    expect(mine().map((m) => m.body).join("\n")).not.toContain("Old critical");   // first-crawl findings are the digest's job
    expect(mine().find((m) => /ranking drop/i.test(m.subject))!.body).toContain("crm software: 4 -> 16");
    expect(mine().find((m) => /ranking drop/i.test(m.subject))!.body).not.toContain("invoicing");
    expect(wa.filter((x) => x.to === phone)).toHaveLength(3);
    // running again changes nothing (outbox dedupe keys)
    mails.length = 0; wa.length = 0;
    await sendInstantAlerts(pool, { now, send: async (m) => { mails.push(m); return true; }, sendWa: async (m) => { wa.push(m); return true; } });
    expect(mine()).toHaveLength(0); expect(wa).toHaveLength(0);
    expect(Number((await pool.query("SELECT count(*) AS n FROM email_outbox WHERE kind = 'whatsapp' AND to_email = $1 AND status = 'sent'", [phone])).rows[0].n)).toBe(3);   // audit trail in the same outbox as email
    // other workspaces never receive this project's alerts
    expect(mails.filter((m) => m.to === B.email)).toHaveLength(0);
    // the weekly digest carries the same measured changes
    mails.length = 0;
    await sendWeeklyDigests(pool, { now, force: true, send: async (m) => { mails.push(m); return true; } });
    const dig = mails.find((m) => m.to === O.email && m.kind === "weekly_digest")!;
    expect(dig.body).toContain("New critical issues"); expect(dig.body).toContain("New critical thing"); expect(dig.body).toContain("Ranking drops"); expect(dig.body).toContain("75%");
    // opting out of instant alerts stops them for that user
    expect((await h.put("/api/account/alerts").set(as(O)).send({ instantCritical: false, instantDrops: false })).body).toMatchObject({ instantCritical: false, instantDrops: false });
  });

  // ------------------------------------------------------------------ quick wins, merge planner, brand voice
  it("page-2 finder: positions 11-20 from the rank tracker and Search Console, with the gap to page 1", async () => {
    const ins = (subject_type: string, subject_id: string, value: unknown, source: string, at: string) => withTenant(orgA, (db) => db.query(
      "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,$3,$4,$5,$6,'x',$7,'ok',$8)", [orgA, projA, subject_type, subject_id, source === "gsc" ? "connected" : "observed", source, at, JSON.stringify(value)]), pool);
    expect((await h.get(`/api/projects/${projA}/quick-wins`).set(as(A, orgA))).body).toMatchObject({ items: [], sources: { rankTracker: false, searchConsole: false } });
    await ins("keyword_rank", "seo agency dubai", { rank: 14, url: "https://a-p1.test/agency", items: [] }, "dataforseo", "2026-12-10T00:00:00Z");
    await ins("keyword_rank", "seo audit", { rank: 5, url: "https://a-p1.test/audit", items: [] }, "dataforseo", "2026-12-10T00:00:00Z");
    await ins("keyword_rank", "link building", { rank: null, url: null, items: [] }, "dataforseo", "2026-12-10T00:00:00Z");   // not found: never page 2
    await ins("gsc_query_page", "q1", { query: "seo pricing", page: "https://a-p1.test/pricing", clicks: 4, impressions: 400, position: 12.3 }, "gsc", "2026-12-07T00:00:00Z");
    await ins("gsc_query_page", "q2", { query: "seo audit", page: "https://a-p1.test/audit", clicks: 40, impressions: 900, position: 13.8 }, "gsc", "2026-12-07T00:00:00Z");   // tracker says 5: trust the direct check
    const r = (await h.get(`/api/projects/${projA}/quick-wins`).set(as(A, orgA))).body;
    expect(r.items.map((i: { keyword: string; position: number; gap: number; source: string }) => [i.keyword, i.position, i.gap, i.source])).toEqual([["seo pricing", 12, 2, "search_console"], ["seo agency dubai", 14, 4, "rank_tracker"]]);
    expect(r.items[1].url).toBe("https://a-p1.test/agency");
    expect((await h.get(`/api/projects/${projA}/quick-wins`).set(as(B, orgB))).status).toBe(404);   // other workspace
    expect((await h.get(`/api/projects/${projA}/quick-wins`).set(as(B, orgA))).status).toBe(403);
  });

  it("merge planner: proposals from cannibalisation, approval queue, 301 map only after approval, never automatic", async () => {
    const at = "2026-12-07T00:00:00Z";
    const q = (id: string, query: string, page: string, clicks: number, impressions: number) => withTenant(orgA, (db) => db.query(
      "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page',$3,'connected','gsc','x',$4,'ok',$5)", [orgA, projA, id, at, JSON.stringify({ query, page, clicks, impressions, position: 8 })]), pool);
    await q("m1", "crm pricing", "https://a-p1.test/crm-pricing", 30, 500); await q("m2", "crm pricing", "https://a-p1.test/pricing-crm-old", 2, 120);
    expect((await h.post(`/api/projects/${projA}/merge-plans/suggest`).set(as(A, orgA))).body).toMatchObject({ proposed: 1 });
    expect((await h.post(`/api/projects/${projA}/merge-plans/suggest`).set(as(A, orgA))).body).toMatchObject({ proposed: 1 });   // idempotent
    const plans = (await h.get(`/api/projects/${projA}/merge-plans`).set(as(A, orgA))).body;
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ topic: "crm pricing", keeperUrl: "https://a-p1.test/crm-pricing", status: "proposed" });
    expect(plans[0].redirects).toEqual([{ from: "https://a-p1.test/pricing-crm-old", to: "https://a-p1.test/crm-pricing", status: 301 }]);
    const id = plans[0].id as string;
    expect((await h.get(`/api/projects/${projA}/merge-plans/${id}/redirects.csv`).set(as(A, orgA))).status).toBe(400);   // not approved yet
    // other workspace, and a read-only member, cannot decide
    expect((await h.patch(`/api/projects/${projA}/merge-plans/${id}`).set(as(B, orgB)).send({ status: "approved" })).status).toBe(404);
    const inv = (await h.post("/api/team/invites").set(as(A, orgA)).send({ email: V.email, role: "client_viewer" })).body;
    await h.post(`/api/team/invite/${String(inv.acceptPath).split("token=")[1]}/accept`).set(as(V));
    expect((await h.patch(`/api/projects/${projA}/merge-plans/${id}`).set(as(V, orgA)).send({ status: "approved" })).status).toBe(403);
    expect((await h.patch(`/api/projects/${projA}/merge-plans/${id}`).set(as(A, orgA)).send({ status: "maybe" })).status).toBe(400);
    expect((await h.patch(`/api/projects/${projA}/merge-plans/${id}`).set(as(A, orgA)).send({ status: "approved" })).body).toMatchObject({ status: "approved" });
    const csv = await h.get(`/api/projects/${projA}/merge-plans/${id}/redirects.csv`).set(as(A, orgA));
    expect(csv.status).toBe(200); expect(csv.text).toContain("https://a-p1.test/pricing-crm-old"); expect(csv.text).toContain("301");
    expect((await h.get(`/api/projects/${projA}/merge-plans/${id}/redirects.csv`).set(as(B, orgB))).status).toBe(404);
    // a decided plan is not overwritten by a later suggestion run
    await h.post(`/api/projects/${projA}/merge-plans/suggest`).set(as(A, orgA));
    expect((await h.get(`/api/projects/${projA}/merge-plans`).set(as(A, orgA))).body[0].status).toBe("approved");
    expect((await h.get(`/api/projects/${projB}/merge-plans`).set(as(B, orgB))).body).toEqual([]);
  });

  it("brand voice: rules per project, flags only, read-only members and other workspaces blocked", async () => {
    const base = `/api/projects/${projA}/brand-voice`;
    expect((await h.post(`${base}/check`).set(as(A, orgA)).send({ text: "Cheap SEO!" })).body).toEqual({ configured: false, flags: [] });
    expect((await h.get(base).set(as(A, orgA))).body).toMatchObject({ saved: false, voice: { tone: "neutral" } });
    const voice = { avoid: ["cheap", "guarantee"], use: ["workspace"], tone: "formal", maxSentenceWords: 12, allowExclamation: false, example: "We help teams understand search. We explain each fix in plain words. We never promise rankings." };
    expect((await h.put(base).set(as(V, orgA)).send(voice)).status).toBe(403);
    expect((await h.put(base).set(as(B, orgB)).send(voice)).status).toBe(404);
    expect((await h.put(base).set(as(A, orgA)).send(voice)).body.voice).toMatchObject({ avoid: ["cheap", "guarantee"], tone: "formal", maxSentenceWords: 12, allowExclamation: false });
    const r = (await h.post(`${base}/check`).set(as(A, orgA)).send({ text: "It's a cheap plan, we guarantee results!", kind: "title", lang: "en" })).body;
    expect(r.configured).toBe(true);
    expect(r.flags.map((f: { kind: string }) => f.kind).sort()).toEqual(["avoid_term", "avoid_term", "exclamation"]);
    expect(JSON.stringify(r)).not.toContain("rewrite");
    expect((await h.post(`${base}/check`).set(as(A, orgA)).send({ text: "رخيص!", lang: "ar" })).status).toBe(200);
    expect((await h.post(`${base}/check`).set(as(A, orgA)).send({ text: "  " })).status).toBe(400);
    expect((await h.get(`/api/projects/${projA}/brand-voice`).set(as(B, orgB))).status).toBe(404);
  });

  // ------------------------------------------------------------------ admin outreach links, checklist
  it("admin outreach links: personalised, UTM tagged, admins only, invalid sites reported", async () => {
    expect((await h.post("/api/admin/outreach-links").set(as(A)).send({ sites: ["example.com"] })).status).toBe(403);
    const r = await h.post("/api/admin/outreach-links").set(as(admin)).send({ sites: ["Example.com", "https://www.shop.ae/path", "not a site", "example.com"], campaign: "Dubai Dentists", locale: "ar" });
    expect(r.status).toBe(200);
    expect(r.body.invalid).toBe(1);
    const u = new URL(r.body.links[0].url);
    expect(u.pathname).toBe("/ar/free-ai-check"); expect(u.searchParams.get("site")).toBe("example.com"); expect(u.searchParams.get("utm_campaign")).toBe("dubai-dentists"); expect(u.searchParams.get("utm_source")).toBe("outreach");
    expect(r.body.links).toHaveLength(3);   // duplicates removed
    expect((await h.post("/api/admin/outreach-links").set(as(admin)).send({ sites: [] })).status).toBe(400);
  });

  it("getting-started wizard: six steps, resumes from data, other workspaces blocked", async () => {
    const ck = (await h.get(`/api/projects/${projA}/onboarding-checklist`).set(as(A, orgA))).body;
    expect(ck.steps.map((s: { id: string }) => s.id)).toEqual(["site", "audit", "google", "keywords", "prompts", "team"]);
    expect(ck.counts).toMatchObject({ keywordsNeeded: 10, promptsNeeded: 5 });
    expect((await h.get(`/api/projects/${projA}/onboarding-checklist`).set(as(B, orgB))).status).toBe(404);
  });
});
