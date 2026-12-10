import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: five-pillar report + monthly summary", () => {
  const pool = new pg.Pool({ connectionString: url });
  let llmReply = "";
  let llmCalls = 0, lastUser = "";
  let app: Awaited<ReturnType<typeof createApp>>, plain: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpPlain: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: r.body.user.id as string }; };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  let A: Awaited<ReturnType<typeof mk>>, B: Awaited<ReturnType<typeof mk>>, V: Awaited<ReturnType<typeof mk>>, orgA: string, orgB: string, proj: string, empty: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, summaryLlm: { model: "fake-haiku", call: async ({ user }) => { llmCalls++; lastUser = user; return llmReply; } } });
    plain = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, summaryLlm: { model: "m", call: null } });
    await app.init(); await plain.init(); http = request(app.getHttpServer()); httpPlain = request(plain.getHttpServer());
    A = await mk("rp-a"); B = await mk("rp-b"); V = await mk("rp-v");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Report A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Report B" })).body.id;
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.id]), pool);
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "r", rootUrl: "https://rep-a.test/" })).body.id;
    empty = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "e", rootUrl: "https://rep-empty.test/" })).body.id;
    await withTenant(orgA, async (db) => {
      const ins = (type: string, id: string, at: string, v: unknown) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,$3,$4,'connected','gsc','connector_api',$5,'ok',$6)", [orgA, proj, type, id, at, JSON.stringify(v)]);
      await ins("gsc_site_day", "s", "2026-10-10T00:00:00Z", { clicks: 100, impressions: 1000 });
      await ins("gsc_site_day", "s", "2026-11-10T00:00:00Z", { clicks: 60, impressions: 800 });
      await ins("gsc_site_day", "s", "2026-11-11T00:00:00Z", { clicks: 60, impressions: 800 });
      await ins("ga4_source_window", "p:chatgpt.com", "2026-11-20T00:00:00Z", { source: "chatgpt.com", channel: "ai_referral", sessions: 40, keyEvents: 3 });
      await ins("ga4_source_window", "p:google", "2026-11-20T00:00:00Z", { source: "google", channel: "organic", sessions: 900, keyEvents: 10 });
    }, pool);
  });
  afterAll(async () => { await app.close(); await plain.close(); await pool.end(); });

  it("gathers a month: month vs previous month, GA4 latest snapshot per source, no data = null", async () => {
    llmReply = "";
    const r = await httpPlain.post(`/api/projects/${proj}/monthly-report`).set(as(A, orgA)).send({ month: "2026-11" });
    expect(r.status).toBe(201);
    const m = Object.fromEntries([...r.body.report.pillars, r.body.report.context, r.body.report.delivery].flatMap((p: { metrics: { id: string }[] }) => p.metrics).map((x: { id: string }) => [x.id, x]));
    expect(m["search.clicks"]).toMatchObject({ value: 120, previous: 100 });
    expect(m["traffic.sessions"].value).toBe(940); expect(m["traffic.ai_sessions"].value).toBe(40); expect(m["traffic.ai_key_events"].value).toBe(3);
    expect(m["answer.schema_invalid"].value).toBeNull();           // never crawled: unknown, not 0
    expect(m["ai.mention_rate"].value).toBeNull();
    expect(r.body.summary).toMatchObject({ generatedBy: "template", infoClass: "generated" });
    expect(r.body.summary.claims.every((c: { metricIds: string[] }) => c.metricIds.length > 0)).toBe(true);
    const e = (await httpPlain.post(`/api/projects/${empty}/monthly-report`).set(as(A, orgA)).send({ month: "2026-11" })).body;
    expect(e.report.pillars.map((p: { key: string }) => p.key)).toEqual(["win_search", "map_prompts", "answer_clearly", "prove_expertise", "earn_mentions"]);
    expect(e.report.delivery.key).toBe("delivery");
    const ext = e.report.pillars.flatMap((p: { metrics: { value: number | null }[] }) => p.metrics);
    expect(ext.every((x: { value: number | null }) => x.value === null)).toBe(true);        // empty project: external-data pillars are all unknown, never 0
  });

  it("LLM summary: only metrics are sent; invented numbers are dropped; replaces the stored report; list shows it", async () => {
    llmReply = JSON.stringify([{ text: "Search clicks were 120, up from 100.", metricIds: ["search.clicks"] }, { text: "Sessions reached 940.", metricIds: ["traffic.sessions"] }, { text: "Leads doubled to 77.", metricIds: ["traffic.key_events"] }]);
    const r = await http.post(`/api/projects/${proj}/monthly-report`).set(as(A, orgA)).send({ month: "2026-11" });
    expect(r.body.summary).toMatchObject({ generatedBy: "llm", model: "fake-haiku", dropped: 1 });
    expect(r.body.summary.claims).toHaveLength(2);
    expect(lastUser).not.toMatch(/rep-a\.test|Report A|@test\.local/);
    const got = (await http.get(`/api/projects/${proj}/monthly-report?month=2026-11`).set(as(A, orgA))).body;
    expect(got).toMatchObject({ stored: true, month: "2026-11" });
    expect(got.summary.generatedBy).toBe("llm");
    expect((await http.get(`/api/projects/${proj}/monthly-reports`).set(as(A, orgA))).body).toHaveLength(1);
    expect((await http.get(`/api/projects/${proj}/monthly-report?month=2026-09`).set(as(A, orgA))).body.stored).toBe(false);
    llmReply = "garbage";
    expect((await http.post(`/api/projects/${proj}/monthly-report`).set(as(A, orgA)).send({ month: "2026-11" })).body.summary.generatedBy).toBe("template");
    expect(llmCalls).toBeGreaterThan(1);
  });

  it("validates input, viewers can read but not generate, other orgs get 404", async () => {
    expect((await http.post(`/api/projects/${proj}/monthly-report`).set(as(A, orgA)).send({ month: "2026-13" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/monthly-report`).set(as(V, orgA)).send({ month: "2026-11" })).status).toBe(403);
    expect((await http.get(`/api/projects/${proj}/monthly-report?month=2026-11`).set(as(V, orgA))).status).toBe(200);
    expect((await http.get(`/api/projects/${proj}/monthly-report?month=2026-11`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/monthly-report`).set(as(B, orgB)).send({ month: "2026-11" })).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/monthly-reports`).set(as(B, orgB))).status).toBe(404);
    const leak = await withTenant(orgB, (db) => db.query("SELECT count(*)::int n FROM monthly_reports"), pool);
    expect(leak.rows[0].n).toBe(0);                              // RLS: org B sees none of A's rows
  });

  it("unified analytics: rolling window with journey stages; out-of-window data is null; 404 for other orgs; days clamped", async () => {
    const r = await http.get(`/api/projects/${proj}/analytics?days=28`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body.journey.map((x: { key: string }) => x.key)).toEqual(["found", "cited", "visited", "chosen"]);
    const m = Object.fromEntries(r.body.journey.flatMap((x: { metrics: { id: string }[] }) => x.metrics).map((x: { id: string }) => [x.id, x]));
    expect(m["traffic.sessions"].value).toBe(940);
    expect(m["search.clicks"].value).toBeNull();                       // GSC days are older than 28 days: unknown, not 0
    expect(JSON.stringify(r.body)).not.toMatch(/score/i);
    expect((await http.get(`/api/projects/${proj}/analytics?days=9999`).set(as(A, orgA))).body.days).toBe(90);
    expect((await http.get(`/api/projects/${proj}/analytics`).set(as(B, orgB))).status).toBe(404);
  });
  it("plan §2G pillars carry content/citation/prompt metrics from stored data", async () => {
    const cohort = (await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send({ name: "c", lang: "en", region: "ae", prompts: ["p one", "p two"], aliases: [{ alias: "Rep", script: "latin" }] })).body.id;
    const [p1] = await withTenant(orgA, async (db) => (await db.query("SELECT id FROM prompts WHERE cohort_id = $1", [cohort])).rows.map((r) => r.id as string), pool);
    await withTenant(orgA, async (db) => {
      const ans = (cited: string[], mention: boolean) => db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,'chatgpt','ai_interface','ok',1,'2026-11-15T00:00:00Z','t','[]',$5)", [orgA, proj, cohort, p1, JSON.stringify({ mentions: [], mentionsBrand: mention, citedDomains: cited, extractor: "rules-v1" })]);
      await ans(["rep-a.test", "x.test"], true); await ans(["other.test"], false);
      const runId = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled, finished_at) VALUES ($1,$2,'r',10,1,'completed',10,'2026-11-20T00:00:00Z') RETURNING id", [orgA, proj])).rows[0].id;
      const f = (await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'summary-block-missing',1,'medium','t',0.9,2,$3,$3,'{}') RETURNING id", [orgA, proj, runId])).rows[0].id;
      for (const u of ["/a", "/b"]) await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,$3)", [orgA, f, u]);
      await db.query("INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,$3,$4)", [orgA, proj, JSON.stringify({ name: "Rep LLC", url: "https://rep-a.test/", services: ["a", "b"], locations: [], sameAs: [] }), A.id]);
    }, pool);
    const r = await httpPlain.post(`/api/projects/${proj}/monthly-report`).set(as(A, orgA)).send({ month: "2026-11" });
    const m = Object.fromEntries([...r.body.report.pillars, r.body.report.context, r.body.report.delivery].flatMap((p: { metrics: { id: string }[] }) => p.metrics).map((x: { id: string }) => [x.id, x]));
    expect(m["ai.citation_rate"]).toMatchObject({ value: 0.5, denominator: 2 });
    expect(m["ai.mention_rate"].value).toBe(0.5);
    expect(m["answer.summary_missing"].value).toBe(2);
    expect(m["answer.schema_invalid"].value).toBe(0);              // crawled, rule never fired: a real zero
    expect(m["prompts.tracked"].value).toBe(2);
    expect(m["expertise.fact_flags"].value).toBe(0);                // brand facts exist and no answer contradicts them: a real zero
    expect(m["search.avg_position"]).toBeTruthy();
    expect(m["prompts.conversational_queries"].value).toBeNull();   // no GSC queries in the window: unknown
  });
});
