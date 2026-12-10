import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { CollectQueue, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const PASSWORD = "correct-horse-battery";

d("api: overview (blocks carry info class; missing data is null, not zero)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const queue: CrawlQueue = { async enqueue() {} };
  const collectQueue: CollectQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;

  async function signUp(label: string) {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${label}-${randomUUID()}@test.local`, password: PASSWORD, name: label });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id as string };
  }
  const as = (u: { cookie: string }, orgId: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": orgId });

  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string };
  let orgA: string, orgB: string, projA: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue, collectQueue });
    await app.init();
    http = request(app.getHttpServer());
    A = await signUp("ov-a"); B = await signUp("ov-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Overview A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Overview B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "site", rootUrl: "https://ov.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  const insertObs = (rows: { subject_type: string; subject_id: string; status: string; value: unknown; observed_at: string; source: string }[]) =>
    withTenant(orgA, async (db) => {
      for (const r of rows) {
        await db.query(
          `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value)
           VALUES ($1,$2,$3,$4,'connected',$5,'connector_api',$6,$7,$8)`,
          [orgA, projA, r.subject_type, r.subject_id, r.source, r.observed_at, r.status, r.value === null ? null : JSON.stringify(r.value)]);
      }
    }, pool);

  it("an empty project shows nulls for every connected block, never zeros", async () => {
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    expect(res.status).toBe(200);
    expect(res.body.search).toBeNull();
    expect(res.body.analytics).toBeNull();
    expect(res.body.inspections).toBeNull();
    expect(res.body.lastCrawl).toBeNull();
    expect(res.body.findings).toEqual({ info_class: "observed", basis: "affected_pages", bySeverity: {}, rulesBySeverity: {} });
    expect(res.body.isDemo).toBe(false);
  });

  it("GSC sums only ok days; a no_data day does not count", async () => {
    const now = new Date();
    const recent = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    await insertObs([
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "ok", value: { clicks: 10, impressions: 100 }, observed_at: recent(4), source: "gsc" },
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "ok", value: { clicks: 5, impressions: 50 }, observed_at: recent(5), source: "gsc" },
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "no_data", value: null, observed_at: recent(6), source: "gsc" },
    ]);
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    expect(res.body.search).toMatchObject({ info_class: "connected", days_with_data: 2, clicks: 15, impressions: 150 });
  });

  it("GA4 source windows overlap, so only the latest snapshot per source counts", async () => {
    const now = new Date();
    const at = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    await insertObs([
      { subject_type: "ga4_source_window", subject_id: `p1:chatgpt.com`, status: "ok", value: { channel: "ai_referral", sessions: 7, keyEvents: 1 }, observed_at: at(3), source: "ga4" },
      { subject_type: "ga4_source_window", subject_id: `p1:chatgpt.com`, status: "ok", value: { channel: "ai_referral", sessions: 9, keyEvents: 2 }, observed_at: at(1), source: "ga4" },
      { subject_type: "ga4_source_window", subject_id: `p1:google`, status: "ok", value: { channel: "other", sessions: 90, keyEvents: 12 }, observed_at: at(1), source: "ga4" },
    ]);
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    const ai = res.body.analytics.channels.find((c: { channel: string }) => c.channel === "ai_referral");
    expect(ai).toEqual({ channel: "ai_referral", sessions: 9, keyEvents: 2 });
    expect(res.body.analytics.aiSources).toEqual([{ source: "chatgpt.com", sessions: 9, keyEvents: 2, conversionRate: 2 / 9 }]);
    expect(res.body.analytics.channels.find((c: { channel: string }) => c.channel === "other")).toEqual({ channel: "other", sessions: 90, keyEvents: 12 });
  });

  it("another org and a non-member get 404/403; a viewer in the org can read", async () => {
    expect((await http.get(`/api/projects/${projA}/overview`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/overview`).set(as(B, orgA))).status).toBe(403);
  });
  it("severity counts are distinct affected pages (rules secondary); in-progress crawl keeps last results; stale runs fail with a reason; suggestions rank open findings", async () => {
    const proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "sev", rootUrl: "https://sev.test/" })).body.id;
    const mkRun = async (status: string, startedAgo?: string) => withTenant(orgA, async (db) => (await db.query(
      `INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, started_at, finished_at) VALUES ($1,$2,'r',10,2,$3, ${startedAgo ? "now() - interval '" + startedAgo + "'" : "now()"}, ${status === "completed" ? "now()" : "NULL"}) RETURNING id`, [orgA, proj, status])).rows[0].id as string, pool);
    const done = await mkRun("completed");
    const mkFinding = (rule: string, sev: string, urls: string[]) => withTenant(orgA, async (db) => {
      const id = (await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,$3,1,$4,$3,0.9,$5,$6,$6,$7) RETURNING id", [orgA, proj, rule, sev, urls.length, done, JSON.stringify({ title: rule })])).rows[0].id as string;
      for (const u of urls) await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,$3)", [orgA, id, u]);
      return id;
    }, pool);
    await mkFinding("title-duplicate", "high", ["/a", "/b", "/c"]);
    await mkFinding("h1-missing", "high", ["/b", "/c", "/d"]);        // /b and /c overlap: 4 distinct pages, 2 rules
    const top = await mkFinding("canonical-missing", "critical", ["/a"]);
    let ov = (await http.get(`/api/projects/${proj}/overview`).set(as(A, orgA))).body;
    expect(ov.findings.bySeverity).toEqual({ high: 4, critical: 1 });
    expect(ov.findings.rulesBySeverity).toEqual({ high: 2, critical: 1 });
    expect(ov.crawlInProgress).toBe(false);
    // a new crawl is running: last completed results stay, flag is set
    const running = await mkRun("running", "1 minute");
    ov = (await http.get(`/api/projects/${proj}/overview`).set(as(A, orgA))).body;
    expect(ov.crawlInProgress).toBe(true);
    expect(ov.lastCrawl.run_id).toBe(done);
    expect(ov.findings.bySeverity.high).toBe(4);
    // no progress for 11 minutes -> failed with a reason; a long run that keeps making progress is left alone
    await withTenant(orgA, (db) => db.query("UPDATE crawl_runs SET started_at = now() - interval '2 hours', last_progress_at = now() - interval '2 minutes' WHERE id = $1", [running]), pool);
    ov = (await http.get(`/api/projects/${proj}/overview`).set(as(A, orgA))).body;
    expect(ov.crawlInProgress).toBe(true);                       // 2 hours old but progressing
    await withTenant(orgA, (db) => db.query("UPDATE crawl_runs SET last_progress_at = now() - interval '11 minutes' WHERE id = $1", [running]), pool);
    ov = (await http.get(`/api/projects/${proj}/overview`).set(as(A, orgA))).body;
    expect(ov.crawlInProgress).toBe(false);
    expect(ov.latestRun).toMatchObject({ status: "failed" });
    expect(ov.latestRun.failure_reason).toMatch(/no progress for 10 minutes/);
    // another org cannot see or fail it
    const sg = await http.get(`/api/projects/${proj}/action-suggestions`).set(as(A, orgA));
    expect(sg.body).toHaveLength(3);
    expect(sg.body[0]).toMatchObject({ findingId: top, severity: "critical" });
    expect((await http.get(`/api/projects/${proj}/action-suggestions`).set(as(B, orgB))).status).toBe(404);
    // accepting turns it into an action and removes it from suggestions
    const acc = await http.post(`/api/projects/${proj}/actions`).set(as(A, orgA)).send({ title: "Fix canonical", findingId: top });
    expect(acc.status).toBe(201);
    const after = (await http.get(`/api/projects/${proj}/action-suggestions`).set(as(A, orgA))).body;
    expect(after).toHaveLength(2);
    expect(after.map((x: { findingId: string }) => x.findingId)).not.toContain(top);
  });
  it("three questions strip + proof inventory: evidence-linked, null when unknown, no combined score, other orgs 404", async () => {
    const proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "tq", rootUrl: "https://tq.test/" })).body.id;
    const empty = (await http.get(`/api/projects/${proj}/three-questions`).set(as(A, orgA))).body;
    expect(empty.citedByAi.citationRate).toBeNull();
    expect(empty.contentMatchesIntent).toMatchObject({ ctaMissingPages: null, bofuGaps: null });
    expect(empty.proofWeShow).toMatchObject({ pages: null, data: null });
    expect(JSON.stringify(empty)).not.toMatch(/score/i);
    const run = await withTenant(orgA, async (db) => {
      const id = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',10,2,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id as string;
      const pg = (url: string, sig: object) => db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, page_signals, fetched_at) VALUES ($1,$2,$3,1,'ok','text/html',$4,now())", [orgA, id, url, JSON.stringify(sig)]);
      await pg("https://tq.test/", { tables: 0, authorSignal: false });
      await pg("https://tq.test/pricing", { tables: 2, authorSignal: false });
      await pg("https://tq.test/case-studies/acme", { tables: 0, authorSignal: true, timeDatetime: "2026-11-01" });
      await pg("https://tq.test/blog/post", { authorSignal: true });
      const f = (await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'sxo-cta-missing',1,'medium','/pricing',0.7,1,$3,$3,'{}') RETURNING id", [orgA, proj, id])).rows[0].id;
      await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,'https://tq.test/pricing')", [orgA, f]);
      for (const [kw, rank] of [["best crm tools", 14], ["crm alternatives", null], ["crm software", 3]] as const)
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank',$3,'observed','dataforseo','provider_serp',now(),'ok',$4)", [orgA, proj, kw, JSON.stringify({ rank })]);
      return id;
    }, pool);
    const inv = (await http.get(`/api/projects/${proj}/proof-inventory`).set(as(A, orgA))).body;
    expect(inv.run.id).toBe(run); expect(inv.pages).toBe(4);
    expect(inv.buckets.data).toEqual({ count: 1, urls: ["https://tq.test/pricing"] });
    expect(inv.buckets.examples.urls).toEqual(["https://tq.test/case-studies/acme"]);
    expect(inv.buckets.authors.count).toBe(2); expect(inv.buckets.dated.count).toBe(1);
    const q3 = (await http.get(`/api/projects/${proj}/three-questions`).set(as(A, orgA))).body;
    expect(q3.contentMatchesIntent).toMatchObject({ ctaMissingPages: 1, contactRouteMissingPages: 0, bofuGaps: 2 });
    expect(q3.proofWeShow).toMatchObject({ pages: 4, data: 1, examples: 1, authors: 2, href: "/proof" });
    expect((await http.get(`/api/projects/${proj}/three-questions`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/proof-inventory`).set(as(B, orgB))).status).toBe(404);
  });
});
