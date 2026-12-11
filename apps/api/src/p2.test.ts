import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { verifyWebhook, type PageSnapshot } from "@ddseo/shared";
import { createApp } from "./app.js";
import { checkDaily, checkUptime, probePage, sweepMonitors } from "./monitor.js";
import { deliverDue, emitEvent, encryptUrl, pushToUsers, scanEvents } from "./events.js";
import { refreshCompetitorPages } from "./competitor.js";
import { runSheetExport } from "./integrations.controller.js";
import { API_LIMITER } from "./publicapi.controller.js";
import { applyReferralReward } from "./referral.controller.js";
import { sendInstantAlerts } from "./alerts.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: post-launch P2 (monitor, hooks, API keys, board, tools, referral, push)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const savedAdmin = process.env.ADMIN_EMAILS, savedKey = process.env.TOKEN_ENC_KEY;
  const adminEmail = `p2-admin-${randomUUID()}@test.local`;
  const mails: { to: string; kind: string; subject: string; body: string }[] = [];
  const posts: { url: string; body: string; headers?: Record<string, string> }[] = [];
  let postResult: { ok: boolean; status: number | null; error?: string; blocked?: boolean } = { ok: true, status: 200 };
  const pages = new Map<string, PageSnapshot & { ms: number | null }>();
  const snap = (o: Partial<PageSnapshot> = {}): PageSnapshot & { ms: number | null } => ({ fetched: true, status: 200, title: "Home", metaDescription: "D", metaRobots: "index", canonical: null, noindex: false, schemaTypes: ["Organization"], ms: 40, ...o });
  const sheetCalls: unknown[] = [];
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  const noQ = { async enqueue() {} };
  const deps = {
    guard: { allowLoopbackForTesting: true }, gapMs: 0, allowHttp: true,
    fetchPage: async (u: string) => pages.get(u) ?? snap(), tlsValidTo: async () => new Date(Date.now() + 90 * 86_400_000), domainExpiry: async () => new Date(Date.now() + 400 * 86_400_000),
    send: async (m: { to: string; kind: string; subject: string; body: string }) => { mails.push(m); return true; },
    post: async (u: string, body: string, o: { headers?: Record<string, string> }) => { posts.push({ url: u, body, headers: o.headers }); return postResult; },
    sheets: async (o: unknown) => { sheetCalls.push(o); return "ok" as const; },
  };
  const mk = async (l: string, email = `${l}-${randomUUID()}@p2-test.com`) => {
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { email, id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  type U = Awaited<ReturnType<typeof mk>>;
  const as = (u: U, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: U, name: string) => (await h.post("/api/orgs").set(as(u)).send({ name })).body.id as string;
  const mkProject = async (u: U, org: string, root: string) => (await h.post("/api/projects").set(as(u, org)).send({ name: root, rootUrl: `https://${root}/` })).body.id as string;
  const completedRun = async (org: string, proj: string, pagesList: { url: string; title?: string; status?: number; depth?: number; simhash?: string; robots?: string }[]) =>
    withTenant(org, async (db) => {
      const run = (await db.query<{ id: string }>("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled, finished_at) VALUES ($1,$2,'t',50,3,'completed',$3, now()) RETURNING id", [org, proj, pagesList.length])).rows[0]!.id;
      for (const p of pagesList) await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, status_code, fetch_status, content_type, title, meta_robots, fetched_at, page_signals) VALUES ($1,$2,$3,$4,$5,'ok','text/html',$6,$7,now(),$8)", [org, run, p.url, p.depth ?? 1, p.status ?? 200, p.title ?? null, p.robots ?? null, JSON.stringify(p.simhash ? { simhash: p.simhash } : {})]);
      return run;
    }, pool);
  /** The test suites run unlimited (FREE_TIER_LIMITS=0); plan-dependent checks switch the free plan on for one call. */
  const free = async <T,>(fn: () => Promise<T>) => { process.env.FREE_TIER_LIMITS = "1"; try { return await fn(); } finally { process.env.FREE_TIER_LIMITS = "0"; } };
  let A: U, B: U, V: U, admin: U, orgA: string, orgB: string, projA: string, projB: string;

  beforeAll(async () => {
    process.env.TOKEN_ENC_KEY = "ab".repeat(32); process.env.ADMIN_EMAILS = adminEmail;
    await pool.query("INSERT INTO admins (email) VALUES ($1) ON CONFLICT DO NOTHING", [adminEmail]);
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { send: deps.send, guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0 }, p2: deps });
    await app.init(); h = request(app.getHttpServer());
    [A, B, V, admin] = [await mk("p2-a"), await mk("p2-b"), await mk("p2-v"), await mk("p2-admin", adminEmail)];
    orgA = await mkOrg(A, "P2 A"); orgB = await mkOrg(B, "P2 B");
    projA = await mkProject(A, orgA, "a-p2.test"); projB = await mkProject(B, orgB, "b-p2.test");
    // V is a read-only viewer of workspace A
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.id]), pool);
  });
  afterAll(async () => {
    process.env.ADMIN_EMAILS = savedAdmin; if (!savedAdmin) delete process.env.ADMIN_EMAILS; process.env.TOKEN_ENC_KEY = savedKey; if (!savedKey) delete process.env.TOKEN_ENC_KEY;
    await pool.query("DELETE FROM admins WHERE email = $1", [adminEmail]); await app.close(); await pool.end();
  });

  // ------------------------------------------------------------------ monitor
  it("monitor: own-host only, baseline then changes, alerts by email and webhook, uptime down/recovered, cross-tenant", async () => {
    expect((await h.put(`/api/projects/${projA}/monitor`).set(as(A, orgA)).send({ extraPages: ["https://evil.com/x"] })).status).toBe(400);
    expect((await h.put(`/api/projects/${projA}/monitor`).set(as(V, orgA)).send({ enabled: true })).status).toBe(403);
    const on = await h.put(`/api/projects/${projA}/monitor`).set(as(A, orgA)).send({ enabled: true, extraPages: ["https://a-p2.test/pricing"] });
    expect(on.status).toBe(200); expect(on.body).toMatchObject({ enabled: true, host: "a-p2.test", pageCap: 8 });
    expect((await free(() => h.get(`/api/projects/${projA}/monitor`).set(as(A, orgA)))).body.pageCap).toBe(3);   // light mode: 3 key pages on the free plan
    // a chat hook receives monitor alerts
    const hook = await h.post("/api/integrations/endpoints").set(as(A, orgA)).send({ kind: "slack", url: "https://hooks.slack.com/services/T000/B000/xxxx", events: ["monitor.alert"] });
    expect(hook.status).toBe(201);
    const first = await checkDaily(pool, orgA, projA, deps);
    expect(first.events).toBe(0); expect(first.pages).toBe(2);                     // baseline: root + pinned page
    pages.set("https://a-p2.test/", snap({ title: "Hacked", noindex: true, metaRobots: "noindex" }));
    const second = await checkDaily(pool, orgA, projA, deps);
    expect(second.events).toBe(2);
    const ev = (await h.get(`/api/projects/${projA}/monitor`).set(as(A, orgA))).body;
    expect(ev.events.map((e: { kind: string }) => e.kind).sort()).toEqual(["noindex_added", "title_changed"]);
    expect(mails.some((m) => m.kind === "monitor_alert" && m.to === A.email && /noindex/.test(m.body))).toBe(true);
    await deliverDue(pool, { post: deps.post as never });
    expect(posts.some((p) => p.url.startsWith("https://hooks.slack.com/") && /noindex/.test(p.body))).toBe(true);
    // uptime: two failures = down, success = recovered
    pages.set("https://a-p2.test/", snap({ fetched: false, status: null, ms: null }));
    await checkUptime(pool, orgA, projA, deps);
    expect((await h.get(`/api/projects/${projA}/monitor`).set(as(A, orgA))).body.events.some((e: { kind: string }) => e.kind === "uptime_down")).toBe(false);
    await checkUptime(pool, orgA, projA, deps);
    pages.set("https://a-p2.test/", snap());
    await checkUptime(pool, orgA, projA, deps);
    const after = (await h.get(`/api/projects/${projA}/monitor`).set(as(A, orgA))).body;
    expect(after.events.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(["uptime_down", "uptime_recovered"]));
    expect(after.uptime.d7.checks).toBe(3); expect(after.uptime.d7.upPct).toBeCloseTo(33.3, 1);
    // workspace B sees nothing of A's monitor and cannot change it
    expect((await h.get(`/api/projects/${projA}/monitor`).set(as(B, orgB))).status).toBe(404);
    expect((await h.put(`/api/projects/${projA}/monitor`).set(as(B, orgB)).send({ enabled: false })).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/monitor/check`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await pool.query("SELECT count(*)::int n FROM monitor_events")).rows[0].n).toBe(0);   // RLS: no tenant context sees no rows
  });

  it("monitor: the real probe stays on the own host (an off-host redirect is never followed) and never reaches private hosts", async () => {
    const hits: string[] = [];
    const other = http.createServer((req, res) => { hits.push(req.url ?? ""); res.end("x"); });
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const op = (other.address() as AddressInfo).port;
    const own = http.createServer((req, res) => {
      if (req.url === "/jump") { res.writeHead(302, { location: `http://localhost:${op}/secret` }); return res.end(); }
      if (req.url === "/bounce") { res.writeHead(302, { location: "/final" }); return res.end(); }
      res.writeHead(200, { "content-type": "text/html" }); res.end('<html><head><title>Hi</title><meta name="robots" content="noindex"><script type="application/ld+json">{"@type":"Organization"}</script></head><body>ok</body></html>');
    });
    await new Promise<void>((r) => own.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(own.address() as AddressInfo).port}`, guard = { allowLoopbackForTesting: true };
    expect(await probePage(`${base}/jump`, "127.0.0.1", guard)).toMatchObject({ fetched: true, status: 302, title: null });
    expect(hits).toEqual([]);                                                          // the other host was never contacted
    expect(await probePage(`${base}/bounce`, "127.0.0.1", guard)).toMatchObject({ status: 200, title: "Hi", noindex: true, schemaTypes: ["Organization"] });
    expect(await probePage("https://example.com/", "127.0.0.1", guard)).toMatchObject({ status: null });          // not the own host: no request made
    expect((await probePage("https://10.0.0.1/", "10.0.0.1", {})).fetched).toBe(false);                            // production guard: private address blocked
    await new Promise((r) => other.close(r)); await new Promise((r) => own.close(r));
  });

  it("monitor: sweep honours the per-tick cap, intervals and expired licences", async () => {
    const p2 = await mkProject(A, orgA, "a2-p2.test");
    await h.put(`/api/projects/${p2}/monitor`).set(as(A, orgA)).send({ enabled: true });
    await pool.query("DELETE FROM sweep_index WHERE kind = 'monitor' AND ref_id NOT IN ($1,$2)", [projA, p2]);   // the test database keeps monitors of earlier runs
    await withTenant(orgA, (db) => db.query("UPDATE site_monitors SET last_uptime_at = NULL, last_daily_at = NULL WHERE project_id IN ($1,$2)", [projA, p2]), pool);
    expect(await sweepMonitors(pool, "uptime", { ...deps, tickMax: 1 })).toBe(1);       // cap
    expect(await sweepMonitors(pool, "uptime", { ...deps, tickMax: 5 })).toBe(1);       // the other one; the first is not due yet (5-minute spacing)
    expect(await sweepMonitors(pool, "uptime", { ...deps, tickMax: 5 })).toBe(0);
    await h.put(`/api/projects/${p2}/monitor`).set(as(A, orgA)).send({ enabled: false });
    await withTenant(orgA, (db) => db.query("UPDATE site_monitors SET last_daily_at = NULL WHERE project_id = $1", [projA]), pool);
    expect(await sweepMonitors(pool, "daily", { ...deps, tickMax: 5 })).toBe(1);
  });

  // ------------------------------------------------------------------ integrations
  it("hooks: URL rules (https, vendor host, no private targets), secret shown once, signed delivery, retry, block, cross-tenant", async () => {
    const mkHook = (b: object, u = A, o = orgA) => h.post("/api/integrations/endpoints").set(as(u, o)).send(b);
    for (const bad of [{ kind: "webhook", url: "http://example.com/x" }, { kind: "slack", url: "https://evil.com/services/x" }, { kind: "slack", url: "https://hooks.slack.com.evil.com/x" }, { kind: "gchat", url: "https://hooks.slack.com/x" }, { kind: "teams", url: "https://example.com/x" }, { kind: "ftp", url: "https://example.com" }, { kind: "webhook", url: "https://u:p@example.com/x" }, { kind: "webhook", url: "https://example.com/x", events: ["nope"] }])
      expect((await mkHook(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await mkHook({ kind: "webhook", url: "https://hooks.example.com/in", name: "Zap" }, V, orgA)).status).toBe(403);
    const ok = await mkHook({ kind: "webhook", url: "https://hooks.example.com/in?token=abc", name: "Zap", events: ["crawl.completed", "finding.created", "rank.changed"] });
    expect(ok.status).toBe(201); expect(ok.body.secret).toMatch(/^whsec_/);
    const id = ok.body.id as string;
    const list = (await h.get("/api/integrations/endpoints").set(as(A, orgA))).body as { id: string }[];
    expect(JSON.stringify(list)).not.toContain("token=abc"); expect(JSON.stringify(list)).not.toContain(ok.body.secret);
    expect(list.find((e) => e.id === id)).toMatchObject({ host: "hooks.example.com", active: true });
    expect((await withTenant(orgA, async (db) => (await db.query("SELECT url_enc FROM integration_endpoints WHERE id = $1", [id])).rows[0], pool)).url_enc.toString("latin1")).not.toContain("hooks.example.com");   // encrypted at rest
    // event -> signed delivery
    posts.length = 0;
    expect(await emitEvent(pool, orgA, { event: "crawl.completed", projectId: projA, data: { runId: "r1", pages: 12 }, dedupe: "crawl:r1" })).toBe(1);
    expect(await emitEvent(pool, orgA, { event: "crawl.completed", projectId: projA, data: { runId: "r1", pages: 12 }, dedupe: "crawl:r1" })).toBe(0);     // dedupe
    await deliverDue(pool, { post: deps.post as never });
    const sent = posts.find((p) => p.url === "https://hooks.example.com/in?token=abc")!;
    expect(sent).toBeTruthy();
    expect(verifyWebhook(ok.body.secret, sent.headers!["x-ddseo-timestamp"]!, sent.body, sent.headers!["x-ddseo-signature"]!)).toBe(true);
    expect(JSON.parse(sent.body)).toMatchObject({ event: "crawl.completed", orgId: orgA, data: { pages: 12 } });
    // failures retry with back-off, then fail; a blocked destination is never retried
    postResult = { ok: false, status: 500, error: "HTTP 500" };
    await emitEvent(pool, orgA, { event: "crawl.completed", projectId: projA, data: { runId: "r2" }, dedupe: "crawl:r2" });
    const t0 = new Date();
    await deliverDue(pool, { post: deps.post as never, now: t0 });
    const dl = (await h.get(`/api/integrations/endpoints/${id}/deliveries`).set(as(A, orgA))).body as { status: string; attempts: number }[];
    expect(dl.some((x) => x.status === "pending" && x.attempts === 1)).toBe(true);
    for (let i = 1; i <= 3; i++) await deliverDue(pool, { post: deps.post as never, now: new Date(t0.getTime() + i * 3_600_000) });
    expect((await h.get(`/api/integrations/endpoints/${id}/deliveries`).set(as(A, orgA))).body.some((x: { status: string; attempts: number }) => x.status === "failed" && x.attempts === 4)).toBe(true);
    postResult = { ok: true, status: 200 };
    // the production guard blocks a private target at send time (it shares ssrf.ts with the crawler)
    const priv = await withTenant(orgA, async (db) => (await db.query<{ id: string }>("INSERT INTO integration_endpoints (org_id, kind, name, url_enc, url_host, events) VALUES ($1,'webhook','p',$2,'10.0.0.1',$3) RETURNING id", [orgA, encryptUrl("https://10.0.0.1/hook"), ["rank.changed"]])).rows[0]!.id, pool);
    await pool.query("INSERT INTO sweep_index (kind, ref_id, org_id) VALUES ('integration',$1,$2) ON CONFLICT DO NOTHING", [priv, orgA]);
    await emitEvent(pool, orgA, { event: "rank.changed", projectId: projA, data: { keyword: "k", from: 4, to: 9 }, dedupe: "rank:k:1" });
    await deliverDue(pool, {});                                                          // no fake post: the real guardedPost refuses 10.0.0.1
    expect((await withTenant(orgA, async (db) => (await db.query("SELECT status, attempts FROM integration_deliveries WHERE endpoint_id = $1", [priv])).rows[0], pool))).toMatchObject({ status: "blocked", attempts: 1 });
    // cross-tenant: B cannot see, change, test, delete or read deliveries of A's hook
    const as_ = as(B, orgB);
    expect((await h.get("/api/integrations/endpoints").set(as_)).body).toEqual([]);
    expect((await h.patch(`/api/integrations/endpoints/${id}`).set(as_).send({ active: false })).status).toBe(404);
    expect((await h.post(`/api/integrations/endpoints/${id}/test`).set(as_).send({})).status).toBe(404);
    expect((await h.delete(`/api/integrations/endpoints/${id}`).set(as_)).status).toBe(404);
    expect((await h.get(`/api/integrations/endpoints/${id}/deliveries`).set(as_)).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/board/send`).set(as_).send({ endpointId: id, format: "jira" })).status).toBe(404);
    // test button sends a sample through the same path
    posts.length = 0;
    expect((await h.post(`/api/integrations/endpoints/${id}/test`).set(as(A, orgA)).send({})).body).toMatchObject({ ok: true });
    expect(posts).toHaveLength(1);
  });

  it("hooks: private and loopback targets are refused when the hook is created (production guard)", async () => {
    // a second app without the loopback test allowance
    const strict = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, p2: {} });
    await strict.init(); const sh = request(strict.getHttpServer());
    for (const u of ["https://example.com:8443/x", "https://127.0.0.1/x", "https://10.1.2.3/x", "https://192.168.0.9/x", "https://169.254.169.254/latest", "https://localhost/x", "https://[::1]/x", "https://metadata.google.internal/x"]) {
      const r = await sh.post("/api/integrations/endpoints").set(as(A, orgA)).send({ kind: "webhook", url: u });
      expect(r.status, u).toBe(400);
    }
    await strict.close();
  });

  it("hooks: scan finds new crawls, findings and rank moves since the cursor", async () => {
    const hook = (await h.post("/api/integrations/endpoints").set(as(A, orgA)).send({ kind: "webhook", url: "https://scan.example.com/in" })).body.id as string;
    await withTenant(orgA, (db) => db.query("UPDATE integration_endpoints SET cursor_at = now() - interval '1 hour' WHERE id = $1", [hook]), pool);
    await withTenant(orgA, async (db) => {
      const run = (await db.query<{ id: string }>("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled, finished_at) VALUES ($1,$2,'t',5,2,'completed',9,now() - interval '5 minutes') RETURNING id", [orgA, projA])).rows[0]!.id;
      await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence, template_key) VALUES ($1,$2,'title-missing',1,'critical',1,4,$3,$3,'{\"title\":\"Pages have no title\"}','t')", [orgA, projA, run]);
      for (const [rank, ago] of [[5, 3], [11, 1]] as const) await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank','scan keyword','observed','dataforseo','serp',now() - make_interval(mins => $3),'ok',$4)", [orgA, projA, ago * 10, JSON.stringify({ rank })]);
    }, pool);
    expect(await scanEvents(pool)).toBeGreaterThanOrEqual(3);
    const got = (await withTenant(orgA, async (db) => (await db.query("SELECT event FROM integration_deliveries WHERE endpoint_id = $1 ORDER BY event", [hook])).rows, pool)).map((r) => r.event);
    expect(got).toEqual(["crawl.completed", "finding.created", "rank.changed"]);
    await scanEvents(pool);                                                              // global scan: other suites' endpoints may legitimately have events, so assert only on THIS hook
    expect((await withTenant(orgA, async (db) => (await db.query("SELECT count(*)::int AS n FROM integration_deliveries WHERE endpoint_id = $1", [hook])).rows[0], pool)).n).toBe(3);   // cursor moved: nothing is sent twice
  });

  // ------------------------------------------------------------------ API keys + public API
  it("API keys: stored hashed, shown once, read-only v1 API, rate limit per plan, revoke, cross-tenant, no raw provider rows", async () => {
    expect((await h.post("/api/integrations/keys").set(as(V, orgA)).send({ name: "x" })).status).toBe(403);
    const k = await h.post("/api/integrations/keys").set(as(A, orgA)).send({ name: "Looker" });
    expect(k.status).toBe(201); expect(k.body.key).toMatch(/^ddk_[0-9a-f]{12}_[A-Za-z0-9_-]{32}$/);
    const key = k.body.key as string;
    // hash only: neither table holds the key
    const idx = (await pool.query("SELECT key_hash FROM api_key_index WHERE key_id = $1", [k.body.id])).rows[0];
    expect(idx.key_hash).toBe(createHash("sha256").update(key).digest("hex"));
    expect(JSON.stringify((await withTenant(orgA, async (db) => (await db.query("SELECT * FROM api_keys")).rows, pool)))).not.toContain(key.slice(-20));
    expect(JSON.stringify((await h.get("/api/integrations/keys").set(as(A, orgA))).body)).not.toContain(key.slice(-20));
    const bearer = { Authorization: `Bearer ${key}` };
    expect((await h.get("/api/v1/projects")).status).toBe(401);
    expect((await h.get("/api/v1/projects").set({ Authorization: "Bearer ddk_000000000000_" + "x".repeat(32) })).status).toBe(401);
    const list = await free(() => h.get("/api/v1/projects").set(bearer));
    expect(list.status).toBe(200); expect(list.headers["x-ratelimit-limit"]).toBe("100");
    expect(list.body.map((p: { domain: string }) => p.domain)).toContain("a-p2.test"); expect(list.body.map((p: { domain: string }) => p.domain)).not.toContain("b-p2.test");
    expect((await h.get(`/api/v1/projects/${projB}/findings`).set(bearer)).status).toBe(404);            // other workspace's project
    expect((await h.get(`/api/v1/projects/${projA}/findings?severity=critical`).set(bearer)).body.some((f: { ruleId: string }) => f.ruleId === "title-missing")).toBe(true);
    expect((await h.get(`/api/v1/projects/${projA}/findings?state=bogus`).set(bearer)).status).toBe(400);
    const ranks = (await h.get(`/api/v1/projects/${projA}/ranks`).set(bearer)).body;
    expect(ranks[0]).toMatchObject({ keyword: "scan keyword", position: 11, previousPosition: 5 }); expect(Object.keys(ranks[0]).sort()).toEqual(["checkedAt", "keyword", "position", "previousPosition", "url"]);
    expect((await h.get(`/api/v1/projects/${projA}/ai-metrics`).set(bearer)).body).toEqual([]);
    expect((await h.post("/api/v1/projects").set(bearer).send({})).status).toBe(404);                      // read-only
    const csv = await h.get(`/api/v1/projects/${projA}/export/ranks.csv?key=${key}`);
    expect(csv.status).toBe(200); expect(csv.text.split("\r\n")[0]).toBe("keyword,position,previous_position,url,checked_at");
    expect((await h.get(`/api/v1/projects/${projA}/export/ranks.csv`)).status).toBe(401);
    expect((await h.get(`/api/v1/projects?key=${key}`)).status).toBe(401);                                   // query keys only on the CSV route
    expect((await h.get(`/api/v1/projects/${projA}/export/nope.csv`).set(bearer)).status).toBe(404);
    expect((await h.get("/api/v1/openapi.json")).body.paths).toHaveProperty("/api/v1/projects/{projectId}/ranks");
    // rate limit: 100 per hour on the free plan
    API_LIMITER.reset();
    let last = 200; await free(async () => { for (let i = 0; i < 101; i++) last = (await h.get("/api/v1/projects").set(bearer)).status; });
    expect(last).toBe(429);
    API_LIMITER.reset();
    // B cannot revoke A's key; A can; a revoked key stops at once
    expect((await h.delete(`/api/integrations/keys/${k.body.id}`).set(as(B, orgB))).status).toBe(404);
    expect((await h.delete(`/api/integrations/keys/${k.body.id}`).set(as(A, orgA))).status).toBe(200);
    expect((await h.get("/api/v1/projects").set(bearer)).status).toBe(401);
    expect((await h.get("/api/integrations/keys").set(as(B, orgB))).body).toEqual([]);
  });

  // ------------------------------------------------------------------ board
  it("board: columns, manual cards, move rules, comments, assignee, exports, cross-tenant", async () => {
    const card = await h.post(`/api/projects/${projA}/board/cards`).set(as(A, orgA)).send({ title: "Write the pricing page", dueDate: "2020-01-01", assigneeId: A.id, notes: "n" });
    expect(card.status).toBe(201); const cid = card.body.id as string;
    expect((await h.post(`/api/projects/${projA}/board/cards`).set(as(V, orgA)).send({ title: "x" })).status).toBe(403);
    expect((await h.post(`/api/projects/${projA}/board/cards`).set(as(A, orgA)).send({ title: "x", assigneeId: V.id })).status).toBe(400);   // viewers cannot own work
    const find = (await withTenant(orgA, async (db) => (await db.query("SELECT id FROM findings WHERE project_id = $1 LIMIT 1", [projA])).rows[0], pool)).id as string;
    const linked = (await h.post(`/api/projects/${projA}/actions`).set(as(A, orgA)).send({ title: "Fix titles", findingId: find })).body.id as string;
    let board = (await h.get(`/api/projects/${projA}/board`).set(as(V, orgA))).body;                                       // viewers can read
    expect(board.columns.todo.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining([cid, linked]));
    expect(board.columns.todo.find((c: { id: string }) => c.id === cid)).toMatchObject({ overdue: true, assignee: A.email, hasFinding: false });
    expect(board.members.map((m: { email: string }) => m.email)).toEqual([A.email]);
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as(A, orgA)).send({ column: "in_progress" })).body.column).toBe("in_progress");
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as(V, orgA)).send({ column: "done" })).status).toBe(403);
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as(A, orgA)).send({ column: "verify" })).status).toBe(400);   // no finding to re-crawl
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as(A, orgA)).send({ column: "done" })).body).toMatchObject({ column: "done", status: "done" });
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as(A, orgA)).send({ column: "nope" })).status).toBe(400);
    const blocked = await h.post(`/api/board/cards/${linked}/move`).set(as(A, orgA)).send({ column: "done" });
    expect(blocked.status).toBe(400); expect(blocked.body.code).toBe("move_not_allowed");                                  // a finding card is done only after a re-crawl
    expect((await h.post(`/api/board/cards/${linked}/move`).set(as(A, orgA)).send({ column: "in_progress" })).status).toBe(200);
    expect((await h.patch(`/api/board/cards/${cid}`).set(as(A, orgA)).send({ dueDate: "2030-05-05", title: "Pricing page v2" })).status).toBe(200);
    expect((await h.patch(`/api/board/cards/${cid}`).set(as(A, orgA)).send({ dueDate: "05/05/2030" })).status).toBe(400);
    expect((await h.post(`/api/board/cards/${cid}/comments`).set(as(A, orgA)).send({ body: "Draft is ready" })).status).toBe(201);
    expect((await h.post(`/api/board/cards/${cid}/comments`).set(as(V, orgA)).send({ body: "hi" })).status).toBe(403);
    expect((await h.get(`/api/board/cards/${cid}/comments`).set(as(V, orgA))).body).toMatchObject([{ body: "Draft is ready", author: A.email }]);
    board = (await h.get(`/api/projects/${projA}/board`).set(as(A, orgA))).body;
    expect(board.columns.done[0]).toMatchObject({ id: cid, title: "Pricing page v2", comments: 1, overdue: false });
    for (const [f, header] of [["trello", "Card Name,Card Description,List,Due Date,Members,Labels"], ["asana", "Name,Description,Assignee Email,Due Date,Section/Column,Priority"], ["jira", "Summary,Description,Issue Type,Priority,Status,Assignee,Due Date"], ["csv", "id,title,column,status,due_date,assignee,severity,priority,notes"]] as const) {
      const r = await h.get(`/api/projects/${projA}/board/export?format=${f}`).set(as(A, orgA));
      expect(r.status).toBe(200); expect(r.headers["content-type"]).toContain("text/csv"); expect(r.text.replace("﻿", "").split("\r\n")[0]).toBe(header);
    }
    // send to a webhook as Jira issues
    const hook = (await h.post("/api/integrations/endpoints").set(as(A, orgA)).send({ kind: "webhook", url: "https://zap.example.com/board" })).body.id;
    posts.length = 0;
    const sentBoard = (await h.post(`/api/projects/${projA}/board/send`).set(as(A, orgA)).send({ endpointId: hook, format: "jira" })).body;
    expect(sentBoard).toMatchObject({ ok: true }); expect(sentBoard.sent).toBeGreaterThanOrEqual(2);
    expect(JSON.parse(posts[0]!.body).items[0].fields.issuetype.name).toBe("Task");
    // workspace B
    const as_ = as(B, orgB);
    expect((await h.get(`/api/projects/${projA}/board`).set(as_)).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/board/export`).set(as_)).status).toBe(404);
    expect((await h.post(`/api/board/cards/${cid}/move`).set(as_).send({ column: "todo" })).status).toBe(404);
    expect((await h.patch(`/api/board/cards/${cid}`).set(as_).send({ title: "x" })).status).toBe(404);
    expect((await h.get(`/api/board/cards/${cid}/comments`).set(as_)).status).toBe(404);
    expect((await h.post(`/api/board/cards/${cid}/comments`).set(as_).send({ body: "x" })).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/board/cards`).set(as_).send({ title: "x" })).status).toBe(404);
  });

  // ------------------------------------------------------------------ tools
  it("migration assistant: redirect map from crawls and pasted URLs, formats, compare, lost traffic, cross-tenant", async () => {
    const before = await completedRun(orgA, projA, [{ url: "https://a-p2.test/blog/seo-tips", title: "10 SEO tips for Dubai shops" }, { url: "https://a-p2.test/about", title: "About" }, { url: "https://a-p2.test/old-page", title: "Old page" }]);
    const after = await completedRun(orgA, projA, [{ url: "https://a-p2.test/about", title: "About us" }, { url: "https://a-p2.test/articles/seo-tips-dubai", title: "10 SEO tips for Dubai shops" }, { url: "https://a-p2.test/gone", title: "Zzz", status: 404 }]);
    const map = await h.post(`/api/projects/${projA}/migration/redirect-map`).set(as(A, orgA)).send({ fromRunId: before, toRunId: after, oldUrls: ["https://a-p2.test/legacy/seo-tips-dubai"] });
    expect(map.status).toBe(200);
    const by = (u: string) => map.body.rows.find((r: { from: string }) => r.from.endsWith(u));
    expect(by("/about")).toMatchObject({ to: "https://a-p2.test/about", method: "same_path" });
    expect(by("/blog/seo-tips").to).toBe("https://a-p2.test/articles/seo-tips-dubai");
    expect(by("/legacy/seo-tips-dubai").to).toBe("https://a-p2.test/articles/seo-tips-dubai");
    expect(by("/old-page").to).toBeNull();                                                   // nothing similar: left for a person
    expect(map.body.summary).toMatchObject({ total: 4, unmapped: 1 });
    const csv = await h.post(`/api/projects/${projA}/migration/redirect-map`).set(as(A, orgA)).send({ fromRunId: before, toRunId: after, format: "csv" });
    expect(csv.text).toContain("from,to,method,confidence,needs_review");
    expect((await h.post(`/api/projects/${projA}/migration/redirect-map`).set(as(A, orgA)).send({ fromRunId: before, toRunId: after, format: "apache" })).text).toContain("Redirect 301 /blog/seo-tips https://a-p2.test/articles/seo-tips-dubai");
    expect((await h.post(`/api/projects/${projA}/migration/redirect-map`).set(as(A, orgA)).send({})).status).toBe(400);
    await withTenant(orgA, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page','q','connected','google','gsc',now(),'ok',$3), ($1,$2,'gsc_query_page','q2','connected','google','gsc',now(),'ok',$4)", [orgA, projA, JSON.stringify({ query: "q", page: "https://a-p2.test/old-page", clicks: 70, impressions: 900, position: 4 }), JSON.stringify({ query: "q2", page: "https://a-p2.test/about", clicks: 10, impressions: 100, position: 6 })]), pool);
    const cmp = (await h.post(`/api/projects/${projA}/migration/compare`).set(as(A, orgA)).send({ beforeRunId: before, afterRunId: after })).body;
    expect(cmp.diff.lost).toEqual(["https://a-p2.test/blog/seo-tips", "https://a-p2.test/old-page"]); expect(cmp.diff.added).toContain("https://a-p2.test/gone");
    expect(cmp.lostTraffic.map((r: { url: string; clicks: number }) => [r.url, r.clicks])).toEqual([["https://a-p2.test/old-page", 70]]);
    // B cannot use A's crawls or project
    expect((await h.post(`/api/projects/${projA}/migration/compare`).set(as(B, orgB)).send({ beforeRunId: before, afterRunId: after })).status).toBe(404);
    expect((await h.post(`/api/projects/${projB}/migration/compare`).set(as(B, orgB)).send({ beforeRunId: before, afterRunId: after })).status).toBe(404);   // run belongs to another workspace
    expect((await h.post(`/api/projects/${projB}/migration/redirect-map`).set(as(B, orgB)).send({ fromRunId: before })).status).toBe(404);
  });

  it("content checker: text, HTML, URL (SSRF-guarded), competitor terms", async () => {
    const text = "# How to pick a CRM\n\nPick a CRM by listing the three tasks your team repeats daily, then trial two tools on exactly those tasks for a week before paying.\n\n## What is a CRM?\n\nIt stores customer contacts.\n\n## Does it cost much?\n\nPlans start free.";
    const r = await h.post("/api/content-check").set(as(A, orgA)).send({ text });
    expect(r.status).toBe(200); expect(r.body.items.find((i: { id: string }) => i.id === "answer-first").status).toBe("pass");
    expect(JSON.stringify(r.body)).not.toMatch(/"score"/);
    const site = http.createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(req.url === "/rival" ? "<html><body><main><h1>CRM guide</h1><p>HubSpot and Salesforce pipeline pipeline pipeline automation automation automation.</p></main></body></html>" : '<html lang="ar" dir="ltr"><head><title>t</title></head><body><main><h1>عنوان</h1><p>مرحبا بكم في موقعنا الذي يقدم خدمات كثيرة للعملاء في المدينة وخارجها كل يوم.</p></main></body></html>'); });
    await new Promise<void>((x) => site.listen(0, "127.0.0.1", x));
    const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    const u = await h.post("/api/content-check").set(as(A, orgA)).send({ url: `${base}/page`, competitorUrls: [`${base}/rival`] });
    expect(u.body.items.find((i: { id: string }) => i.id === "rtl").status).toBe("fail");
    expect(u.body.competitorsRead).toBe(1);
    await new Promise((x) => site.close(x));
    expect((await h.post("/api/content-check").set(as(A, orgA)).send({})).status).toBe(400);
    expect((await h.post("/api/content-check").set(as(A, orgA)).send({ url: "ftp://x.com" })).status).toBe(400);
  });

  it("content checker: the production guard refuses private addresses", async () => {
    const strict = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, p2: {} });
    await strict.init(); const sh = request(strict.getHttpServer());
    for (const u of ["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "http://10.0.0.1/", "http://localhost/"]) expect((await sh.post("/api/content-check").set(as(A, orgA)).send({ url: u })).status, u).toBe(400);
    await strict.close();
  });

  it("opportunity sizing: estimated range from Search Console, actions sorted by opportunity, no duplicates", async () => {
    await withTenant(orgA, async (db) => {
      for (const [q, pos, imp] of [["best crm dubai", 8, 2800], ["crm tips", 14, 300], ["top one", 2, 9000]] as const) await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page',$3,'connected','google','gsc',now() + interval '1 minute','ok',$4)", [orgA, projA, q, JSON.stringify({ query: q, page: "https://a-p2.test/crm", clicks: 5, impressions: imp, position: pos })]);
    }, pool);
    const o = (await h.get(`/api/projects/${projA}/opportunities`).set(as(A, orgA))).body;
    expect(o.info_class).toBe("estimated"); expect(o.methodology.en).toMatch(/Estimated/);
    expect(o.items.map((i: { keyword: string }) => i.keyword)).toEqual(["best crm dubai", "crm tips"]);
    expect(o.items[0]).toMatchObject({ basis: "search_console", info_class: "estimated" }); expect(o.items[0].extraClicksHigh).toBeGreaterThan(o.items[0].extraClicksLow);
    expect(o.unsized.map((u: { keyword: string }) => u.keyword)).toContain("scan keyword");     // tracked but no demand data: listed, not guessed
    const act = await h.post(`/api/projects/${projA}/opportunities/action`).set(as(A, orgA)).send({ keyword: "best crm dubai", extraClicksLow: o.items[0].extraClicksLow, extraClicksHigh: o.items[0].extraClicksHigh });
    expect(act.status).toBe(201); expect(act.body.priority).toBeGreaterThan(40);
    expect((await h.post(`/api/projects/${projA}/opportunities/action`).set(as(A, orgA)).send({ keyword: "best crm dubai" })).status).toBe(409);
    expect((await h.get(`/api/projects/${projA}/opportunities`).set(as(B, orgB))).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/opportunities/action`).set(as(B, orgB)).send({ keyword: "x" })).status).toBe(404);
  });

  it("competitor watch: baseline then new pages, rank jumps, new AI citations; cross-tenant", async () => {
    await h.post(`/api/projects/${projA}/competitors`).set(as(A, orgA)).send({ domain: "rival.test" });
    let sitemap = ["https://rival.test/a", "https://rival.test/b"];
    const fetchText = async () => `<urlset>${sitemap.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
    expect(await refreshCompetitorPages(pool, orgA, projA, { fetchText, gapMs: 0 })).toEqual({ domains: 1, added: 0 });      // baseline
    sitemap = [...sitemap, "https://rival.test/new-1", "https://rival.test/new-2", "https://other.test/not-theirs"];
    expect(await refreshCompetitorPages(pool, orgA, projA, { fetchText, gapMs: 0 })).toEqual({ domains: 1, added: 2 });
    await withTenant(orgA, async (db) => {
      const cohort = (await db.query<{ id: string }>("INSERT INTO prompt_cohorts (org_id, project_id, name, version, lang, region, collection_policy) VALUES ($1,$2,'c',1,'en','AE','{}') RETURNING id", [orgA, projA])).rows[0]!.id;
      const prompt = (await db.query<{ id: string }>("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,'best crm?','customer') RETURNING id", [orgA, cohort])).rows[0]!.id;
      await db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, extraction) VALUES ($1,$2,$3,$4,'chatgpt','ai_model_api','ok',1,now() - interval '1 day','a',$5)", [orgA, projA, cohort, prompt, JSON.stringify({ mentions: [], mentionsBrand: false, citedDomains: ["rival.test"], extractor: "t" })]);
      for (const [rank, mins] of [[9, 120], [2, 5]] as const) await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank','crm dubai','observed','dataforseo','serp',now() - make_interval(mins => $3),'ok',$4)", [orgA, projA, mins, JSON.stringify({ rank: 7, items: [{ type: "organic", rank, domain: "rival.test", url: "https://rival.test/a" }] })]);
    }, pool);
    const w = (await h.get(`/api/projects/${projA}/competitor-watch`).set(as(A, orgA))).body;
    expect(w.newPages).toEqual([{ domain: "rival.test", count: 2, sample: expect.any(Array) }]);
    expect(w.rankJumps).toEqual([{ keyword: "crm dubai", domain: "rival.test", from: 9, to: 2, kind: "entered_top3" }]);
    expect(w.citations).toEqual([{ domain: "rival.test", count: 1, surfaces: ["chatgpt"] }]);
    expect((await h.get(`/api/projects/${projA}/competitor-watch`).set(as(B, orgB))).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/competitor-watch/run`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/competitor-watch/run`).set(as(V, orgA)).send({})).status).toBe(403);
    expect((await pool.query("SELECT count(*)::int n FROM competitor_pages")).rows[0].n).toBe(0);   // RLS
  });

  it("Arabic brand variants: suggestions are generated, accepted ones feed AI aliases and keywords", async () => {
    const cohort = await h.post(`/api/projects/${projA}/cohorts`).set(as(A, orgA)).send({ name: "ar-brand", lang: "ar", region: "AE", prompts: ["افضل شركة"], aliases: [{ alias: "Al Noor Dental", script: "latin" }] });
    expect(cohort.status).toBe(201);
    const ks = await withTenant(orgA, async (db) => { const s = (await db.query<{ id: string }>("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,'k') RETURNING id", [orgA, projA])).rows[0]!.id; await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,'Al Noor Dental clinic','en')", [orgA, s]); return s; }, pool);
    const v = (await h.get(`/api/projects/${projA}/brand-variants`).set(as(A, orgA))).body;
    expect(v.suggestions.length).toBeGreaterThan(2);
    const brand = v.brand as string;
    const pick = v.suggestions.filter((s: { alias: string }) => /[؀-ۿ]/.test(s.alias)).slice(0, 2);
    expect(pick.length).toBe(2);
    const acc = (await h.post(`/api/projects/${projA}/brand-variants/accept`).set(as(A, orgA)).send({ brand, aliases: pick, trackKeywords: true })).body;
    expect(acc.aliasesAdded).toBeGreaterThanOrEqual(pick.length);
    const kwCount = (await withTenant(orgA, async (db) => (await db.query("SELECT count(*)::int n FROM keywords WHERE keyword_set_id = $1", [ks])).rows[0].n, pool)) as number;
    expect(kwCount).toBe(1 + acc.keywordsAdded);
    expect((await h.post(`/api/projects/${projA}/brand-variants/accept`).set(as(A, orgA)).send({ brand, aliases: pick, trackKeywords: true })).body).toMatchObject({ aliasesAdded: 0, keywordsAdded: 0 });   // idempotent
    expect((await h.get(`/api/projects/${projA}/brand-variants`).set(as(B, orgB))).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/brand-variants/accept`).set(as(V, orgA)).send({ aliases: pick })).status).toBe(403);
    expect((await h.post(`/api/projects/${projA}/brand-variants/accept`).set(as(B, orgB)).send({ aliases: pick })).status).toBe(404);
  });

  // ------------------------------------------------------------------ sheets, push, updates, plan
  it("Sheets export: scheduled dataset, no_provider without the Google app, ok with a writer; cross-tenant", async () => {
    const mkS = (b: object, u = A, o = orgA) => h.post("/api/integrations/sheets").set(as(u, o)).send(b);
    expect((await mkS({ projectId: projA, dataset: "nope", spreadsheet: "x" })).status).toBe(400);
    expect((await mkS({ projectId: projA, dataset: "ranks", spreadsheet: "not a sheet" })).status).toBe(400);
    expect((await mkS({ projectId: projB, dataset: "ranks", spreadsheet: "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" })).status).toBe(404);   // foreign project
    const s = await mkS({ projectId: projA, dataset: "ranks", spreadsheet: "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit", cadence: "daily" });
    expect(s.status).toBe(201); expect(s.body.spreadsheetId).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    const rowsNow = (await runSheetExport(pool, orgA, s.body.id, {}))!;
    expect(rowsNow).toMatchObject({ status: "no_provider" }); expect(rowsNow.rows).toBeGreaterThanOrEqual(1);
    const run = await h.post(`/api/integrations/sheets/${s.body.id}/run`).set(as(A, orgA)).send({});
    expect(run.body).toEqual({ status: "ok", rows: rowsNow.rows });
    const call = sheetCalls.at(-1) as { sheetName: string; rows: string[][] };
    expect(call.sheetName).toBe("DDSEO"); expect(call.rows[0]).toEqual(["keyword", "position", "previous_position", "url", "checked_at"]); expect(call.rows).toHaveLength(rowsNow.rows + 1);
    expect((await h.get("/api/integrations/sheets").set(as(A, orgA))).body[0]).toMatchObject({ last_status: "ok", dataset: "ranks" });
    expect((await h.get("/api/integrations/sheets").set(as(B, orgB))).body).toEqual([]);
    expect((await h.post(`/api/integrations/sheets/${s.body.id}/run`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await h.delete(`/api/integrations/sheets/${s.body.id}`).set(as(B, orgB))).status).toBe(404);
  });

  it("push: only real push services are accepted; no_provider without VAPID keys; fake sender delivers and prunes gone devices", async () => {
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "BNcR" + "a".repeat(60), auth: "b".repeat(20) } };
    expect((await h.post("/api/push/subscribe").set(as(A)).send({ ...sub, endpoint: "https://internal.example.com/x" })).status).toBe(400);
    expect((await h.post("/api/push/subscribe").set(as(A)).send({ ...sub, endpoint: "https://127.0.0.1/x" })).status).toBe(400);
    expect((await h.post("/api/push/subscribe").set(as(A)).send({ ...sub, keys: { p256dh: "bad key!", auth: "x" } })).status).toBe(400);
    expect((await h.post("/api/push/subscribe").send(sub)).status).toBe(401);
    expect((await h.post("/api/push/subscribe").set(as(A)).send(sub)).status).toBe(201);
    expect((await h.get("/api/push/config").set(as(A))).body).toMatchObject({ configured: false, devices: 1 });
    expect(await pushToUsers(pool, [A.id], { title: "t", body: "b", url: "/en" }, "k1")).toBe(0);
    expect((await pool.query("SELECT status FROM email_outbox WHERE dedupe_key = $1", [`push:k1:${A.id}`])).rows[0].status).toBe("no_provider");
    const seen: string[] = [];
    expect(await pushToUsers(pool, [A.id], { title: "t", body: "b", url: "/en" }, "k2", async (s) => { seen.push(s.endpoint); return "sent"; })).toBe(1);
    expect(seen).toEqual([sub.endpoint]);
    await pushToUsers(pool, [A.id], { title: "t", body: "b", url: "/en" }, "k3", async () => "gone");
    expect((await h.get("/api/push/config").set(as(A))).body.devices).toBe(0);
    // another account's subscription is not visible or deletable by mine
    await h.post("/api/push/subscribe").set(as(B)).send(sub);
    await h.post("/api/push/unsubscribe").set(as(A)).send({ endpoint: sub.endpoint });
    expect((await h.get("/api/push/config").set(as(B))).body.devices).toBe(1);
    // instant alerts also push
    expect(typeof (await sendInstantAlerts(pool, { send: deps.send as never, push: async () => "sent" }))).toBe("number");
  });

  it("search updates: seeded list for everyone, editable only by platform admins", async () => {
    const l = (await h.get("/api/search-updates?from=2025-01-01&to=2025-12-31").set(as(A, orgA))).body as { name: string; starts_on: string }[];
    expect(l.map((x) => x.name)).toContain("March 2025 core update"); expect(l.every((x) => x.starts_on >= "2025-01-01")).toBe(true);
    expect((await h.get("/api/search-updates")).status).toBe(401);
    expect((await h.post("/api/admin/search-updates").set(as(A)).send({ startsOn: "2026-12-10", name: "x", kind: "core" })).status).toBe(403);
    const c = await h.post("/api/admin/search-updates").set(as(admin)).send({ startsOn: "2026-12-10", name: `Test update ${admin.id.slice(0, 6)}`, kind: "core", url: "https://status.search.google.com/" });
    expect(c.status).toBe(201);
    expect((await h.post("/api/admin/search-updates").set(as(admin)).send({ startsOn: "2026-13-40", name: "x", kind: "core" })).status).toBe(400);
    expect((await h.patch(`/api/admin/search-updates/${c.body.id}`).set(as(admin)).send({ notes: "rolling out" })).status).toBe(200);
    expect((await h.get("/api/search-updates?from=2026-12-01").set(as(A, orgA))).body.some((x: { id: string }) => x.id === c.body.id)).toBe(true);
    expect((await h.delete(`/api/admin/search-updates/${c.body.id}`).set(as(admin))).status).toBe(200);
  });

  it("usage meter: provider spend this month sits beside pages, keywords and prompts", async () => {
    await withTenant(orgA, (db) => db.query("INSERT INTO usage_ledger (org_id, provider, unit, quantity, cost_usd, provider_charge_ref) VALUES ($1,'dataforseo','serp',1,0.5,$2)", [orgA, `p2-${randomUUID()}`]), pool);
    const plan = (await free(() => h.get("/api/plan").set(as(A, orgA)))).body;
    const spend = plan.meters.find((m: { kind: string }) => m.kind === "providerSpendAedPerMonth");
    expect(spend).toMatchObject({ used: 1.8, limit: expect.any(Number) });     // 0.50 USD x 3.67 AED
  });

  // ------------------------------------------------------------------ referral
  it("referral: code, claim rules, +30 days once when the invited company redeems, credit for a referrer without a licence", async () => {
    const O1 = await mk("ref-1"), O2 = await mk("ref-2"), O3 = await mk("ref-3");
    const r1 = await mkOrg(O1, "Referrer"), r2 = await mkOrg(O2, "Invited"), r3 = await mkOrg(O3, "Invited 2");
    const mine = (await h.get("/api/referral").set(as(O1, r1))).body;
    expect(mine.code).toMatch(/^[A-Z2-9]{8}$/); expect(mine.link).toContain(`ref=${mine.code}`); expect(mine.days).toBe(30);
    expect((await h.get("/api/referral").set(as(O1, r1))).body.code).toBe(mine.code);   // stable
    const key = async () => ((await h.post("/api/admin/licences").set(as(admin)).send({ count: 1 })).body.keys[0] as string);
    // rules
    expect((await h.post("/api/referral/claim").set(as(O1, r1)).send({ code: mine.code })).status).toBe(400);     // own code
    expect((await h.post("/api/referral/claim").set(as(O2, r2)).send({ code: "ZZZZZZZZ" })).status).toBe(400);
    expect((await h.post("/api/referral/claim").set(as(O2, r2)).send({ code: "abc" })).status).toBe(400);
    const sameOwner = await mkOrg(O1, "Second workspace of the referrer");
    expect((await h.post("/api/referral/claim").set(as(O1, sameOwner)).send({ code: mine.code })).status).toBe(400);   // same owner = self-referral
    expect((await h.post("/api/referral/claim").set(as(O2, r2)).send({ code: mine.code.toLowerCase() })).status).toBe(200);
    expect((await h.post("/api/referral/claim").set(as(O2, r2)).send({ code: mine.code })).status).toBe(409);        // once per workspace
    expect((await h.get("/api/referral").set(as(O2, r2))).body.referredBy).toBe(true);
    // referrer has no licence yet: the reward becomes credit
    expect((await h.post("/api/licences/redeem").set(as(O2)).send({ key: await key(), orgId: r2 })).status).toBeLessThan(300);
    const me = (await h.get("/api/referral").set(as(O1, r1))).body;
    expect(me).toMatchObject({ rewarded: 1, creditDays: 30 }); expect(me.claims[0]).toMatchObject({ status: "rewarded", rewardDays: 30 });
    expect(await applyReferralReward(pool, r2)).toEqual({ rewarded: false, days: 0 });                                  // idempotent
    // referrer redeems later: the credit is added to the new licence
    const redeemed = await h.post("/api/licences/redeem").set(as(O1)).send({ key: await key(), orgId: r1 });
    expect(redeemed.status).toBeLessThan(300);
    const exp = (await pool.query("SELECT expires_at, redeemed_at FROM licences WHERE redeemed_org = $1", [r1])).rows[0];
    expect(Math.round((exp.expires_at.getTime() - exp.redeemed_at.getTime()) / 86_400_000)).toBe(120);                  // 90 + 30
    expect((await h.get("/api/referral").set(as(O1, r1))).body.creditDays).toBe(0);
    // a second invited company extends the live licence directly
    expect((await h.post("/api/referral/claim").set(as(O3, r3)).send({ code: mine.code })).status).toBe(200);
    await h.post("/api/licences/redeem").set(as(O3)).send({ key: await key(), orgId: r3 });
    const exp2 = (await pool.query("SELECT expires_at FROM licences WHERE redeemed_org = $1", [r1])).rows[0].expires_at as Date;
    expect(Math.round((exp2.getTime() - exp.expires_at.getTime()) / 86_400_000)).toBe(30);
    // viewers cannot see a code; other workspaces cannot read the claims; a claim after redeeming is refused
    expect((await h.get("/api/referral").set(as(V, orgA))).body.code).toBeNull();
    expect((await h.get("/api/referral").set(as(O2, r2))).body.claims).toEqual([]);
    const O4 = await mk("ref-4"), r4 = await mkOrg(O4, "Late"); await h.post("/api/licences/redeem").set(as(O4)).send({ key: await key(), orgId: r4 });
    expect((await h.post("/api/referral/claim").set(as(O4, r4)).send({ code: mine.code })).status).toBe(409);
  });
});
