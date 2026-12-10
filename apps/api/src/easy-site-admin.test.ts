import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { FREE_LIMITS, GROWTH_LIMITS } from "@ddseo/shared";
import { createApp } from "./app.js";
import type { QueueAdmin } from "./admin-queues.js";
import { analyseInstant } from "./instant-check.js";
import { RateLimiter } from "./ratelimit.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

describe("instant check analysis (pure)", () => {
  const good = `<!doctype html><html><head><title>Acme Dental Clinic in Dubai</title><meta name="description" content="Family dental clinic in Dubai Marina with same-day appointments, whitening, braces and emergency care for adults and children."><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Dentist"},{"@type":"Organization"}]}</script></head><body>hi</body></html>`;
  const base = { status: 200, headers: {}, html: good, ms: 300, robotsStatus: 200, robotsTxt: "User-agent: *\nAllow: /\n" };
  const by = (c: ReturnType<typeof analyseInstant>) => Object.fromEntries(c.map((x) => [x.id, x]));

  it("a healthy page: five checks, all good", () => {
    const c = analyseInstant(base);
    expect(c.map((x) => x.id)).toEqual(["indexable", "ai_crawlers", "title_meta", "mobile_speed", "schema"]);
    expect(c.every((x) => x.status === "good")).toBe(true);
    expect(by(c).schema!.facts.types).toContain("Dentist");
  });
  it("noindex, blocked robots and blocked AI bots are reported as such", () => {
    expect(by(analyseInstant({ ...base, html: good.replace("<title>", '<meta name="robots" content="noindex"><title>') })).indexable!.status).toBe("bad");
    expect(by(analyseInstant({ ...base, headers: { "x-robots-tag": "noindex" } })).indexable!.facts.noindex).toBe(true);
    const blocked = analyseInstant({ ...base, robotsTxt: "User-agent: *\nDisallow: /\n" });
    expect(by(blocked).indexable!.status).toBe("bad"); expect(by(blocked).ai_crawlers!.status).toBe("bad");
    const some = analyseInstant({ ...base, robotsTxt: "User-agent: GPTBot\nDisallow: /\n" });
    expect(by(some).ai_crawlers!.status).toBe("warn"); expect(by(some).ai_crawlers!.facts.blocked).toBe(1);
  });
  it("missing robots.txt allows everything; an unreadable one is unknown, never guessed", () => {
    expect(by(analyseInstant({ ...base, robotsStatus: 404, robotsTxt: null })).ai_crawlers!.status).toBe("good");
    const u = by(analyseInstant({ ...base, robotsStatus: null, robotsTxt: null }));
    expect(u.ai_crawlers!.status).toBe("unknown"); expect(u.indexable!.status).toBe("warn");
  });
  it("title and description, speed band and schema", () => {
    const t = by(analyseInstant({ ...base, html: "<html><head></head><body>x</body></html>" }));
    expect(t.title_meta!.status).toBe("bad"); expect(t.schema!.status).toBe("warn"); expect(t.mobile_speed!.facts.viewport).toBe(false); expect(t.mobile_speed!.status).toBe("warn");
    expect(by(analyseInstant({ ...base, ms: 4000 })).mobile_speed!.status).toBe("bad");
    expect(by(analyseInstant({ ...base, html: good.replace(/<meta name="description"[^>]*>/, "") })).title_meta!.status).toBe("warn");
    expect(by(analyseInstant({ ...base, status: 500 })).indexable!.status).toBe("bad");
    expect(by(analyseInstant({ ...base, status: 500 })).mobile_speed!.status).toBe("unknown");
  });
});

d("api: easy public site + easy admin (plan 2Y)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const owner = new pg.Pool({ connectionString: process.env.DB_OWNER_URL ?? url });   // the runtime role cannot delete licence requests; test clean-up uses the owner
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, site: Awaited<ReturnType<typeof startFixtureSite>>;
  const sent: { to: string; kind: string; subject: string; body: string }[] = [];
  const noQ = { async enqueue() {} };
  const limiter = new RateLimiter();
  /** In-memory queue admin: the real one opens Redis connections that close noisily when the app shuts down. */
  const queueAdmin: QueueAdmin = { async counts() { return { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: false }; }, async pause() {}, async resume() {}, async failed() { return []; }, async retry() { return false; }, async remove() { return false; }, async redisInfo() { return {}; } };
  const mk = async (email: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: "Pat Example" });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: res.body.user.id as string, email };
  };
  const as = (u: { cookie: string }) => ({ Cookie: u.cookie, Origin: ORIGIN });
  let admin: Awaited<ReturnType<typeof mk>>, plain: Awaited<ReturnType<typeof mk>>, member: Awaited<ReturnType<typeof mk>>;

  beforeAll(async () => {
    site = await startFixtureSite();
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, taskQueue: noQ as never, queueAdmin, publicDeps: { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, limiter, send: async (m) => { sent.push(m); return true; }, turnstile: async () => true } });
    await app.init(); http = request(app.getHttpServer());
    admin = await mk(`adm-${randomUUID()}@test.local`); plain = await mk(`plain-${randomUUID()}@test.local`); member = await mk(`mem-${randomUUID()}@acme-test.com`);
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [admin.email]);
  });
  afterAll(async () => { await pool.query("DELETE FROM admins WHERE email = $1", [admin.email]); await pool.query("DELETE FROM admin_settings WHERE key IN ('notify_email','notify_whatsapp','whatsapp_number','licence_requests_manual')"); await site.close(); await app.close(); await pool.end(); await owner.end(); });

  // ---------------------------------------------------------------- public
  it("instant check: five plain checks from a public home page, rate limited, private targets refused, nothing stored", async () => {
    limiter.reset();
    const r = await http.post("/api/public/instant-check").send({ url: site.origin });
    expect(r.status).toBe(200);
    expect(r.body.checks.map((c: { id: string }) => c.id)).toEqual(["indexable", "ai_crawlers", "title_meta", "mobile_speed", "schema"]);
    expect(r.body.checks.every((c: { status: string }) => ["good", "warn", "bad", "unknown"].includes(c.status))).toBe(true);
    expect(Object.keys(r.body)).not.toContain("score");
    expect(r.body.checks.find((c: { id: string }) => c.id === "mobile_speed").facts.method).toBe("estimate");
    expect((await http.post("/api/public/instant-check").send({ url: "" })).status).toBe(400);
    for (let i = 0; i < 11; i++) await http.post("/api/public/instant-check").send({ url: site.origin });
    const blocked = await http.post("/api/public/instant-check").send({ url: site.origin });
    expect(blocked.status).toBe(429); expect(blocked.body.code).toBe("rate_limited");
    const strict = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, taskQueue: noQ as never, queueAdmin, publicDeps: { limiter: new RateLimiter(), perHostIntervalMs: 0 } });
    await strict.init();
    expect((await request(strict.getHttpServer()).post("/api/public/instant-check").send({ url: "http://169.254.169.254/" })).status).toBe(400);
    await strict.close();
  });

  it("plans endpoint is the same numbers the server enforces (free and growth)", async () => {
    const r = await http.get("/api/public/plans");
    expect(r.status).toBe(200);
    expect(r.body.free).toMatchObject({ projects: FREE_LIMITS.projects, crawledPagesPerMonth: FREE_LIMITS.crawledPagesPerMonth, trackedKeywords: FREE_LIMITS.trackedKeywords, aiPrompts: FREE_LIMITS.aiPrompts });
    expect(r.body.growth).toMatchObject({ projects: GROWTH_LIMITS.projects, crawledPagesPerMonth: GROWTH_LIMITS.crawledPagesPerMonth, days: 90 });
    expect(r.body.free.projects).toBeLessThan(r.body.growth.projects);
  });

  it("licence request in two steps: status link, optional details, status never shows the key or the email", async () => {
    limiter.reset(); sent.length = 0;
    const email = `s${randomUUID().slice(0, 8)}@gmail.com`;
    const bad = await http.post("/api/public/licence-request").send({ email, phone: "abc" });
    expect(bad.status).toBe(400);
    const r = await http.post("/api/public/licence-request").send({ email, site: "example.com" });
    expect(r.status).toBe(201); expect(r.body.statusToken).toMatch(/^[0-9a-f]{48}$/);
    expect(sent[0]!.body).toMatch(/request-licence\/status\?token=[0-9a-f]{48}/);                      // confirmation email carries the status link
    expect(sent[0]!.body).toMatch(/request-licence\/verify\?token=[0-9a-f]{48}/);
    const st = r.body.statusToken as string;
    expect((await http.get(`/api/public/licence-request/status/${st}`)).body.state).toBe("unverified");
    expect((await http.get("/api/public/licence-request/status/" + "0".repeat(48))).status).toBe(404);
    expect((await http.get("/api/public/licence-request/status/not-a-token")).status).toBe(404);
    // step 2
    expect((await http.post("/api/public/licence-request/details").send({ statusToken: st, company: "Acme", phone: "+971 50 123 4567", note: "agency" })).status).toBe(200);
    expect((await http.post("/api/public/licence-request/details").send({ statusToken: st, phone: "<script>" })).status).toBe(400);
    expect((await http.post("/api/public/licence-request/details").send({ statusToken: "1".repeat(48), company: "x" })).status).toBe(404);
    expect((await pool.query("SELECT company, phone FROM licence_requests WHERE email = $1", [email])).rows[0]).toMatchObject({ company: "Acme", phone: "+971 50 123 4567" });
    // the status token cannot confirm the email or release a key
    expect((await http.post("/api/public/licence-request/verify").send({ token: st })).status).toBe(400);
    const vt = /verify\?token=([0-9a-f]{48})/.exec(sent[0]!.body)![1]!;
    await pool.query("INSERT INTO admin_settings (key, value) VALUES ('licence_requests_manual', 'true') ON CONFLICT (key) DO UPDATE SET value = 'true'");
    const v = await http.post("/api/public/licence-request/verify").send({ token: vt });
    expect(v.body.status).toBe("pending_approval");
    const pending = await http.get(`/api/public/licence-request/status/${st}`);
    expect(pending.body.state).toBe("pending"); expect(JSON.stringify(pending.body)).not.toMatch(/DDSEO-|@/);
    await pool.query("DELETE FROM admin_settings WHERE key = 'licence_requests_manual'");
  });

  // ---------------------------------------------------------------- admin
  it("every new admin endpoint is admin-only (403 for a plain user and for signed-out)", async () => {
    const id = randomUUID();
    for (const [m, path] of [["get", "/api/admin/today"], ["get", "/api/admin/notifications"], ["get", "/api/admin/search?q=ab"], ["get", "/api/admin/user-email-templates"], ["get", `/api/admin/activity?target=${id}`], ["post", "/api/admin/requests/bulk-approve"], ["post", "/api/admin/workspaces/bulk-extend"], ["post", "/api/admin/emails/bulk-resend"], ["post", `/api/admin/users/${id}/email`]] as const) {
      expect((await http[m](path).set(as(plain))).status, path).toBe(403);
      expect((await http[m](path)).status, path).toBe(403);
    }
  });

  it("Today inbox lists pending requests, new sign-ups and ending licences; bell counts them; internal accounts never appear", async () => {
    await owner.query("DELETE FROM licence_requests WHERE licence_id IS NULL AND decided_at IS NULL");   // test database only: leftovers from other suites would fill the 50-row inbox
    const em = `inbox-${randomUUID().slice(0, 8)}@acme-test.com`;
    const rid = (await pool.query("INSERT INTO licence_requests (email, email_norm, company, site, token_hash, verified_at) VALUES ($1,$1,'Inbox Co','inbox.test',$2, now()) RETURNING id", [em, randomUUID()])).rows[0].id as string;
    const t = (await http.get("/api/admin/today").set(as(admin))).body;
    expect(t.requests.map((r: { id: string }) => r.id)).toContain(rid);
    expect(t.signups.map((s: { email: string }) => s.email)).toContain(member.email);
    expect(Object.keys(t.counts)).toEqual(["requests", "failed", "expiring", "signups"]);
    const n = (await http.get("/api/admin/notifications").set(as(admin))).body;
    expect(n.total).toBeGreaterThanOrEqual(1); expect(n.items.some((i: { id: string }) => i.id === `req:${rid}`)).toBe(true);
    await owner.query("DELETE FROM licence_requests WHERE id = $1", [rid]);
  });

  it("global search finds users, workspaces, requests; short queries return nothing; quick actions point at real admin routes", async () => {
    const org = (await http.post("/api/orgs").set(as(member)).send({ name: "Searchable Zebra Co" })).body.id as string;
    expect((await http.get("/api/admin/search?q=a").set(as(admin))).body.results).toEqual([]);
    const byUser = (await http.get(`/api/admin/search?q=${encodeURIComponent(member.email.slice(0, 12))}`).set(as(admin))).body.results;
    expect(byUser.some((r: { type: string; id: string }) => r.type === "user" && r.id === member.id)).toBe(true);
    const byWs = (await http.get("/api/admin/search?q=zebra").set(as(admin))).body.results;
    const ws = byWs.find((r: { type: string }) => r.type === "workspace");
    expect(ws.id).toBe(org); expect(ws.actions[0].path).toBe(`/api/admin/workspaces/${org}/extend`);
    // search text is never interpreted as SQL or a wildcard
    expect((await http.get("/api/admin/search?q=%25%25").set(as(admin))).status).toBe(200);
    expect((await http.get(`/api/admin/search?q=${encodeURIComponent("'; drop table users; --")}`).set(as(admin))).status).toBe(200);
  });

  it("bulk approve and bulk extend: partial failures reported, audited, ids validated, 100 max", async () => {
    sent.length = 0;
    const mkReq = async () => (await pool.query("INSERT INTO licence_requests (email, email_norm, token_hash, verified_at) VALUES ($1,$1,$2, now()) RETURNING id", [`bulk-${randomUUID().slice(0, 8)}@gmail.com`, randomUUID()])).rows[0].id as string;
    const [a, b] = [await mkReq(), await mkReq()];
    expect((await http.post("/api/admin/requests/bulk-approve").set(as(admin)).send({ ids: [] })).status).toBe(400);
    expect((await http.post("/api/admin/requests/bulk-approve").set(as(admin)).send({ ids: ["x"] })).status).toBe(400);
    expect((await http.post("/api/admin/requests/bulk-approve").set(as(admin)).send({ ids: Array(101).fill(a) })).status).toBe(400);
    const r = await http.post("/api/admin/requests/bulk-approve").set(as(admin)).send({ ids: [a, b, randomUUID()] });
    expect(r.status).toBe(200); expect(r.body.done).toBe(2);
    expect(r.body.results.filter((x: { ok: boolean }) => !x.ok)).toHaveLength(1);
    expect((await pool.query("SELECT count(*)::int n FROM licence_requests WHERE id = ANY($1) AND licence_id IS NOT NULL", [[a, b]])).rows[0].n).toBe(2);
    expect((await http.post("/api/admin/requests/bulk-approve").set(as(admin)).send({ ids: [a] })).body.done).toBe(0);   // already approved: not approved twice
    expect((await pool.query("SELECT count(*)::int n FROM email_outbox WHERE kind = 'licence' AND to_email IN (SELECT email FROM licence_requests WHERE id = ANY($1))", [[a, b]])).rows[0].n).toBe(2);
    expect((await pool.query("SELECT count(*)::int n FROM admin_audit_log WHERE action = 'licence_request.bulk_approve'")).rows[0].n).toBeGreaterThan(0);
    const org = (await http.post("/api/orgs").set(as(member)).send({ name: "Extend Me" })).body.id as string;
    const lic = (await pool.query("INSERT INTO licences (key_hash, key_hint, batch, status, redeemed_org, redeemed_by, redeemed_at, expires_at, duration_days) VALUES ($1,'ABCD','t','redeemed',$2,$3, now(), now() + interval '5 days', 90) RETURNING id", [randomUUID(), org, member.id])).rows[0].id as string;
    const t = (await http.get("/api/admin/today").set(as(admin))).body;
    expect(t.expiring.some((e: { org_id: string }) => e.org_id === org)).toBe(true);
    const ex = await http.post("/api/admin/workspaces/bulk-extend").set(as(admin)).send({ ids: [org, randomUUID()], days: 30 });
    expect(ex.body).toMatchObject({ done: 1, of: 2 });
    expect((await pool.query("SELECT expires_at > now() + interval '30 days' AS ok FROM licences WHERE id = $1", [lic])).rows[0].ok).toBe(true);
  });

  it("send email to a user from a template (en/ar), custom text, audited; bulk resend only resends failed ones", async () => {
    sent.length = 0;
    const tpl = (await http.get("/api/admin/user-email-templates").set(as(admin))).body;
    expect(tpl.map((x: { id: string }) => x.id)).toEqual(["welcome", "followup", "expiring", "custom"]);
    const r = await http.post(`/api/admin/users/${member.id}/email`).set(as(admin)).send({ template: "welcome", locale: "ar" });
    expect(r.status).toBe(200);
    const row = (await pool.query("SELECT subject, body, kind FROM email_outbox WHERE lower(to_email) = lower($1) AND kind = 'admin_welcome' ORDER BY created_at DESC LIMIT 1", [member.email])).rows[0];
    expect(row.subject).toMatch(/[؀-ۿ]/); expect(row.body).toContain("Pat Example"); expect(row.body).not.toContain("{name}");
    expect((await http.post(`/api/admin/users/${member.id}/email`).set(as(admin)).send({ template: "custom" })).status).toBe(400);   // custom needs text
    expect((await http.post(`/api/admin/users/${member.id}/email`).set(as(admin)).send({ template: "nope" })).status).toBe(400);
    expect((await http.post(`/api/admin/users/${randomUUID()}/email`).set(as(admin)).send({ template: "welcome" })).status).toBe(404);
    expect((await http.post(`/api/admin/users/${member.id}/email`).set(as(admin)).send({ template: "custom", subject: "Hi", body: "Hello {name}" })).status).toBe(200);
    expect((await pool.query("SELECT count(*)::int n FROM admin_audit_log WHERE action = 'user.email' AND target = $1", [member.id])).rows[0].n).toBe(2);
    // activity for this user shows the audited sends
    const act = (await http.get(`/api/admin/activity?target=${member.id}&email=${member.email}`).set(as(admin))).body;
    expect(act.filter((a: { action: string }) => a.action === "user.email")).toHaveLength(2);
    // bulk resend: failed and no_provider only
    const failed = (await pool.query("INSERT INTO email_outbox (to_email, kind, subject, body, status) VALUES ($1,'test','S','B','failed') RETURNING id", [member.email])).rows[0].id as string;
    const okRow = (await pool.query("INSERT INTO email_outbox (to_email, kind, subject, body, status) VALUES ($1,'test','S','B','sent') RETURNING id", [member.email])).rows[0].id as string;
    const before = sent.length;
    const rs = await http.post("/api/admin/emails/bulk-resend").set(as(admin)).send({ ids: [failed, okRow] });
    expect(rs.body.of).toBe(2);
    expect(sent.length - before).toBeLessThanOrEqual(1);
  });

  it("owner alert: a new licence request emails the address set in Settings (and queues WhatsApp until keys exist); empty = nothing; bad email refused", async () => {
    limiter.reset(); sent.length = 0;
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "notify_email", value: "not-an-email" })).status).toBe(400);
    expect((await http.put("/api/admin/settings").set(as(admin)).send({ key: "notify_email", value: "owner@acme-test.com" })).status).toBe(200);
    await http.put("/api/admin/settings").set(as(admin)).send({ key: "notify_whatsapp", value: true });
    await http.put("/api/admin/settings").set(as(admin)).send({ key: "whatsapp_number", value: "+971501234567" });
    const email = `n${randomUUID().slice(0, 8)}@gmail.com`;
    expect((await http.post("/api/public/licence-request").send({ email })).status).toBe(201);
    expect(sent.some((m) => m.to === "owner@acme-test.com" && m.kind === "owner_alert")).toBe(true);
    expect((await pool.query("SELECT status FROM email_outbox WHERE kind = 'whatsapp' AND to_email = '+971501234567' ORDER BY created_at DESC LIMIT 1")).rows[0].status).toBe("no_provider");
    await http.put("/api/admin/settings").set(as(admin)).send({ key: "notify_email", value: "" });
    sent.length = 0;
    expect((await http.post("/api/public/licence-request").send({ email: `n${randomUUID().slice(0, 8)}@gmail.com` })).status).toBe(201);
    expect(sent.some((m) => m.kind === "owner_alert")).toBe(false);
  });

  it("user and workspace detail carry the tab data (licences, emails, projects) and stay admin-only", async () => {
    const u = (await http.get(`/api/admin/users/${member.id}`).set(as(admin))).body;
    expect(Array.isArray(u.licences) && Array.isArray(u.emails) && Array.isArray(u.projects)).toBe(true);
    const org = u.workspaces[0].org_id as string;
    const w = (await http.get(`/api/admin/workspaces/${org}`).set(as(admin))).body;
    expect(Array.isArray(w.licences) && Array.isArray(w.emails)).toBe(true);
    expect((await http.get(`/api/admin/users/${member.id}`).set(as(plain))).status).toBe(403);
  });
});
