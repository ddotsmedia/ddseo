import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import { sendWeeklyDigests, weekKey } from "./digest.js";
import type { CollectQueue, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: easy mode (one-box start, guides, page re-check, progress, share, prefs, digest)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const owner = new pg.Pool({ connectionString: process.env.DB_OWNER_URL ?? url });   // test-only: expire links and clear the outbox
  const queued: { orgId: string; runId: string }[] = [];
  const queue: CrawlQueue = { async enqueue(j) { queued.push(j); } };
  const cq: CollectQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let h: ReturnType<typeof request>;
  let site: http.Server; let base = "";
  let page = "<html><head><title>Hello</title></head><body><h1>Hi</h1></body></html>";
  const signUp = async (l: string) => {
    const email = `${l}-${randomUUID()}@test.local`;
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { email, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: Awaited<ReturnType<typeof signUp>>, B: typeof A, orgA: string, orgB: string, projA: string, runA: string, fMissing: string, fDup: string;

  beforeAll(async () => {
    site = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(req.url?.startsWith("/robots") ? "" : page); });
    await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
    app = await createApp(pool, { queue, collectQueue: cq, publicDeps: { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0 } });
    await app.init();
    h = request(app.getHttpServer());
    [A, B] = [await signUp("easy-a"), await signUp("easy-b")];
    orgA = (await h.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Easy A" })).body.id;
    orgB = (await h.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Easy B" })).body.id;
    projA = (await h.post("/api/projects").set(as(A, orgA)).send({ name: "local", rootUrl: `${base}/` })).body.id;
    runA = (await h.post(`/api/projects/${projA}/crawl-runs`).set(as(A, orgA)).send({})).body.id;
    const ins = (rule: string, sev: string, urls: string[]) => withTenant(orgA, async (db) => {
      const id = (await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,$3,1,$4,'/',0.9,$5,$6,$6,$7) RETURNING id", [orgA, projA, rule, sev, urls.length, runA, JSON.stringify({ title: `T ${rule}`, recommendation: "Fix it." })])).rows[0].id as string;
      for (const u of urls) await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,$3)", [orgA, id, u]);
      return id;
    }, pool);
    fMissing = await ins("title-missing", "high", [`${base}/p1`]);
    fDup = await ins("title-duplicate", "medium", [`${base}/p2`, `${base}/p3`]);
  });
  afterAll(async () => { await app.close(); await pool.end(); await owner.end(); await new Promise((r) => site.close(r)); });

  it("one-box start creates the project with a detected market and queues the first crawl", async () => {
    const before = queued.length;
    const r = await h.post("/api/projects/quick").set(as(A, orgA)).send({ site: "Quick-Start.example.sa/some/page", locale: "en" });
    expect(r.status).toBe(201);
    expect(r.body.market).toMatchObject({ country: "SA", lang: "ar" });
    expect(r.body.runId).toBeTruthy(); expect(queued.length).toBe(before + 1);
    const list = (await h.get("/api/projects").set(as(A, orgA))).body as { id: string; domain: string }[];
    expect(list.find((p) => p.id === r.body.projectId)?.domain).toBe("quick-start.example.sa");
    const m = await withTenant(orgA, (db) => db.query("SELECT country, lang FROM markets WHERE project_id = $1", [r.body.projectId]), pool);
    expect(m.rows[0]).toMatchObject({ country: "SA", lang: "ar" });
  });
  it("one-box start rejects junk and duplicates, and is workspace-scoped", async () => {
    expect((await h.post("/api/projects/quick").set(as(A, orgA)).send({ site: "not a site" })).status).toBe(400);
    expect((await h.post("/api/projects/quick").set(as(A, orgA)).send({ site: "quick-start.example.sa" })).status).toBe(409);
    expect((await h.post("/api/projects/quick").set(as(B, orgA)).send({ site: "other.example.com" })).status).toBe(403);
  });

  it("Do this next ranks quick severe wins first; progress comes from live findings (null never 0)", async () => {
    const r = await h.get(`/api/projects/${projA}/easy?lang=en`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body.doNext[0]).toMatchObject({ findingId: fMissing, effort: "5min", effortLabel: "5 minutes" });
    expect(r.body.doNext.length).toBeLessThanOrEqual(3);
    expect(r.body.progress).toMatchObject({ open: 1, resolved: 0, percent: 0 });
    const ar = await h.get(`/api/projects/${projA}/easy?lang=ar`).set(as(A, orgA));
    expect(ar.body.doNext[0].effortLabel).toBe("5 دقائق");
    const empty = (await h.post("/api/projects").set(as(A, orgA)).send({ name: "empty", rootUrl: "https://empty.example/" })).body.id;
    expect((await h.get(`/api/projects/${empty}/easy`).set(as(A, orgA))).body.progress.percent).toBeNull();
  });

  it("guide is plain language in en and ar, with a generic fallback", async () => {
    const en = (await h.get(`/api/findings/${fMissing}/guide?lang=en`).set(as(A, orgA))).body;
    expect(en.guide.what).toContain("no title"); expect(en.guide.snippet).toContain("<title>"); expect(en.guide.pageLocal).toBe(true);
    const ar = (await h.get(`/api/findings/${fMissing}/guide?lang=ar`).set(as(A, orgA))).body;
    expect(/[؀-ۿ]/.test(ar.guide.what)).toBe(true);
  });

  it("re-check: still present, then fixed (finding resolved, progress recorded); site-wide rules queue a full crawl", async () => {
    page = "<html><head></head><body><h1>Hi</h1></body></html>";
    const still = await h.post(`/api/findings/${fMissing}/recheck`).set(as(A, orgA)).send({});
    expect(still.status).toBe(200); expect(still.body.outcome).toBe("still_present");
    page = "<html><head><title>Now with a title</title></head><body><h1>Hi</h1></body></html>";
    const fixed = await h.post(`/api/findings/${fMissing}/recheck`).set(as(A, orgA)).send({});
    expect(fixed.body).toMatchObject({ outcome: "fixed", state: "resolved", remaining: 0 });
    const row = (await withTenant(orgA, (db) => db.query("SELECT state, resolved_at, affected_count FROM findings WHERE id = $1", [fMissing]), pool)).rows[0];
    expect(row.state).toBe("resolved"); expect(row.resolved_at).toBeTruthy(); expect(row.affected_count).toBe(0);
    const snaps = await withTenant(orgA, (db) => db.query("SELECT source FROM progress_snapshots WHERE project_id = $1", [projA]), pool);
    expect(snaps.rows.some((s) => s.source === "recheck")).toBe(true);
    expect((await h.post(`/api/findings/${fMissing}/recheck`).set(as(A, orgA)).send({})).body.outcome).toBe("already_closed");
    const before = queued.length;
    const full = await h.post(`/api/findings/${fDup}/recheck`).set(as(A, orgA)).send({});
    expect(full.body.outcome).toBe("full_crawl_queued"); expect(queued.length).toBe(before + 1);
    expect((await h.get(`/api/projects/${projA}/easy`).set(as(A, orgA))).body.progress.percent).toBe(100);
  });
  it("an unreachable page is unknown: nothing is claimed fixed", async () => {
    const f = await withTenant(orgA, async (db) => {
      const id = (await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'h1-missing',1,'low','/x/*',0.9,1,$3,$3,'{\"title\":\"x\"}') RETURNING id", [orgA, projA, runA])).rows[0].id as string;
      await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,'http://127.0.0.1:1/never')", [orgA, id]);
      return id;
    }, pool);
    const r = await h.post(`/api/findings/${f}/recheck`).set(as(A, orgA)).send({});
    expect(r.body.outcome).toBe("unknown");
    expect((await withTenant(orgA, (db) => db.query("SELECT state FROM findings WHERE id = $1", [f]), pool)).rows[0].state).toBe("open");
  });

  it("search finds findings by title; fix list downloads as CSV and print-ready HTML", async () => {
    expect((await h.get(`/api/projects/${projA}/search?q=duplicate`).set(as(A, orgA))).body.map((x: { id: string }) => x.id)).toContain(fDup);
    expect((await h.get(`/api/projects/${projA}/search?q=%25`).set(as(A, orgA))).body).toEqual([]);
    const csv = await h.get(`/api/projects/${projA}/fix-list?format=csv`).set(as(A, orgA));
    expect(csv.headers["content-type"]).toContain("text/csv"); expect(csv.text).toContain("severity,issue,pages_affected,effort,how_to_fix,example_pages"); expect(csv.text).toContain("T title-duplicate");
    const html = await h.get(`/api/projects/${projA}/fix-list?format=html&lang=ar`).set(as(A, orgA));
    expect(html.text).toContain('dir="rtl"'); expect(html.headers["content-security-policy"]).toContain("default-src 'none'");
  });

  it("share link: public read-only view, expires, can be turned off; no cross-tenant access", async () => {
    const s = await h.post(`/api/projects/${projA}/report-share`).set(as(A, orgA)).send({});
    expect(s.status).toBe(201); expect(s.body.token.length).toBeGreaterThan(20);
    const pub = await h.get(`/api/public/shared/${s.body.token}?lang=en`);
    expect(pub.status).toBe(200); expect(pub.body.project.name).toBe("local"); expect(pub.body.issues[0].what).toBeTruthy();
    expect(JSON.stringify(pub.body)).not.toMatch(/org_id|orgId|token/i);
    expect((await h.get("/api/public/shared/not-a-real-token-value-0000")).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/report-share`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await h.delete(`/api/projects/${projA}/report-share`).set(as(B, orgB))).body.revoked).toBe(0);
    expect((await h.get(`/api/public/shared/${s.body.token}`)).status).toBe(200);
    const hd = await h.get(`/api/public/shared/${s.body.token}`);
    expect(hd.headers["x-robots-tag"]).toContain("noindex"); expect(hd.headers["referrer-policy"]).toBe("no-referrer"); expect(hd.headers["cache-control"]).toBe("no-store");
    const st = await h.get(`/api/projects/${projA}/report-share`).set(as(A, orgA));
    expect(st.body.viewCount).toBe(3); expect(st.body.lastViewedAt).toBeTruthy(); expect(JSON.stringify(st.body)).not.toContain(s.body.token);
    expect((await h.get(`/api/projects/${projA}/report-share`).set(as(B, orgB))).status).toBe(404);
    const V = await signUp("easy-viewer");
    const vId = (await owner.query("SELECT id FROM users WHERE email = $1", [V.email])).rows[0].id;
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, vId]), pool);
    expect((await h.post(`/api/projects/${projA}/report-share`).set(as(V, orgA)).send({})).status).toBe(403);
    expect((await h.delete(`/api/projects/${projA}/report-share`).set(as(V, orgA))).status).toBe(403);
    await owner.query("UPDATE report_share_index SET expires_at = now() - interval '1 minute'");
    expect((await h.get(`/api/public/shared/${s.body.token}`)).status).toBe(404);
    const s2 = await h.post(`/api/projects/${projA}/report-share`).set(as(A, orgA)).send({});
    expect((await h.delete(`/api/projects/${projA}/report-share`).set(as(A, orgA))).body.revoked).toBeGreaterThanOrEqual(1);
    expect((await h.get(`/api/public/shared/${s2.body.token}`)).status).toBe(404);
  });

  it("negative cross-tenant: org B cannot use org A's findings or projects", async () => {
    expect((await h.get(`/api/projects/${projA}/easy`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/findings/${fDup}/guide`).set(as(B, orgB))).status).toBe(404);
    expect((await h.post(`/api/findings/${fDup}/recheck`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/fix-list`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/search?q=title`).set(as(B, orgB))).body).toEqual([]);
  });

  it("prefs belong to the signed-in user only; weekly digest respects opt-out, de-duplicates per week, and is in the user's language", async () => {
    expect((await h.get("/api/account/prefs").set({ Cookie: A.cookie })).body).toEqual({ weeklyEmail: true, locale: "en" });
    expect((await h.put("/api/account/prefs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ weeklyEmail: "yes" })).status).toBe(400);
    expect((await h.get("/api/account/prefs").set({ Cookie: B.cookie })).body.weeklyEmail).toBe(true);
    await withTenant(orgA, (db) => db.query("UPDATE crawl_runs SET status = 'completed', finished_at = now() WHERE id = $1", [runA]), pool);
    const sent: string[] = [];
    const send = async (m: { to: string }) => { sent.push(m.to); return true; };
    const now = new Date("2026-12-14T08:00:00Z"); // Monday
    await sendWeeklyDigests(pool, { now, send });
    const mine = async () => (await pool.query("SELECT subject, body FROM email_outbox WHERE to_email = $1 AND kind = 'weekly_digest'", [A.email])).rows;
    const first = await mine();
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(first[0].body).toContain("Top 3 wins"); expect(first[0].body).toContain("T title-missing");
    await sendWeeklyDigests(pool, { now: new Date("2026-12-14T09:00:00Z"), send });
    expect((await mine()).length).toBe(first.length);
    expect(await sendWeeklyDigests(pool, { now: new Date("2026-12-15T09:00:00Z"), send })).toBe(0);   // Tuesday: nothing
    expect(weekKey(now)).toBe("2026-W51");
    const put = await h.put("/api/account/prefs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ weeklyEmail: false, locale: "ar" });
    expect(put.body).toEqual({ weeklyEmail: false, locale: "ar" });
    await owner.query("DELETE FROM email_outbox WHERE to_email = $1", [A.email]);
    await sendWeeklyDigests(pool, { now: new Date("2026-12-21T08:00:00Z"), send });
    expect((await mine()).length).toBe(0);
  });
});
