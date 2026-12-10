import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: AI actions (long-tail ideas, SERP angles) — injected model, validated output", () => {
  const pool = new pg.Pool({ connectionString: url });
  let reply = "", lastPrompt = "", fail = false;
  let app: Awaited<ReturnType<typeof createApp>>, off: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpOff: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, summaryLlm: { model: "fake-haiku", call: async ({ user }) => { lastPrompt = user; if (fail) throw new Error("down"); return reply; } } });
    off = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, summaryLlm: { model: "m", call: null } });
    await app.init(); await off.init(); http = request(app.getHttpServer()); httpOff = request(off.getHttpServer());
    A = await mk("aa-a"); B = await mk("aa-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "AI Act A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "AI Act B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "p", rootUrl: "https://aiact-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await off.close(); await pool.end(); });

  it("without a model key: friendly 503; with no inputs: friendly 400", async () => {
    const r = await httpOff.post(`/api/projects/${proj}/ai/long-tail`).set(as(A, orgA));
    expect(r.status).toBe(503); expect(r.body.message).not.toMatch(/\b503\b/);
    const none = await http.post(`/api/projects/${proj}/ai/long-tail`).set(as(A, orgA));
    expect(none.status).toBe(400); expect(none.body.message).toMatch(/tracked keywords|Search Console/);
  });

  it("long-tail: groups come from validated model output, known keywords are removed, input is saved as evidence", async () => {
    await http.post(`/api/projects/${proj}/keyword-sets`).set(as(A, orgA)).send({ name: "s", keywords: [{ text: "crm software", lang: "en" }] });
    await withTenant(orgA, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page','q::p','connected','gsc','connector_api',now(),'ok',$3)", [orgA, proj, JSON.stringify({ query: "crm for small shops", page: "/" })]), pool);
    reply = JSON.stringify([{ theme: "Small business", ideas: ["crm software", "crm for small bakeries", "free crm for freelancers"] }]);
    const r = await http.post(`/api/projects/${proj}/ai/long-tail`).set(as(A, orgA));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ infoClass: "generated", model: "fake-haiku" });
    expect(r.body.groups[0].ideas).toEqual(["crm for small bakeries", "free crm for freelancers"]);
    expect(r.body.evidence.queries).toContain("crm for small shops");
    expect(lastPrompt).not.toMatch(/aiact-a\.test|AI Act A|@test\.local/);
    fail = true;
    const bad = await http.post(`/api/projects/${proj}/ai/long-tail`).set(as(A, orgA));
    fail = false;
    expect(bad.status).toBe(502); expect(bad.body.message).not.toMatch(/\b502\b/);
    expect((await http.get(`/api/projects/${proj}/ai/outputs?kind=long_tail`).set(as(A, orgA))).body).toHaveLength(1);
  });

  it("serp angles: needs stored top 10; coverage computed from valid ranks; rate limit; tenant isolation", async () => {
    expect((await http.post(`/api/projects/${proj}/ai/serp-angles`).set(as(A, orgA)).send({ keyword: "crm pricing" })).body.message).toMatch(/Run rank tracking/);
    const items = Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, type: "organic", url: `https://c${i}.test/p`, title: `Result ${i + 1}`, domain: `c${i}.test` }));
    await withTenant(orgA, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank','crm pricing','observed','dataforseo','provider_api',now(),'ok',$3)", [orgA, proj, JSON.stringify({ rank: 4, items })]), pool);
    reply = JSON.stringify([{ angle: "Price table", coveredByRanks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 77] }, { angle: "Local vendors", coveredByRanks: [] }, { angle: "Reviews", coveredByRanks: [2, 4] }]);
    const r = await http.post(`/api/projects/${proj}/ai/serp-angles`).set(as(A, orgA)).send({ keyword: "crm pricing" });
    expect(r.status).toBe(201);
    expect(r.body.angles.map((a: { coverage: string }) => a.coverage)).toEqual(["all", "none", "some"]);
    expect(r.body.evidence.results).toHaveLength(10);
    expect((await http.post(`/api/projects/${proj}/ai/serp-angles`).set(as(B, orgB)).send({ keyword: "crm pricing" })).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/ai/outputs`).set(as(B, orgB))).status).toBe(404);
    expect((await withTenant(orgB, (db) => db.query("SELECT count(*)::int n FROM ai_outputs"), pool)).rows[0].n).toBe(0);
    process.env.AI_ACTIONS_PER_DAY = "1";
    const lim = await http.post(`/api/projects/${proj}/ai/serp-angles`).set(as(A, orgA)).send({ keyword: "crm pricing" });
    delete process.env.AI_ACTIONS_PER_DAY;
    expect(lim.status).toBe(429); expect(lim.body.message).toMatch(/Try again tomorrow/);
  });
  it("brand perception: only answers that mention the brand are read; descriptors must be verbatim; aggregated per surface+method; works read-only without a key", async () => {
    const cohort = (await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send({ name: "perc", lang: "en", region: "ae", prompts: ["best crm", "top crm tools"], aliases: [{ alias: "Acme", script: "latin" }] })).body.id;
    const [p1, p2] = await withTenant(orgA, async (db) => (await db.query("SELECT id FROM prompts WHERE cohort_id = $1 ORDER BY text", [cohort])).rows.map((r) => r.id as string), pool);
    const ins = (prompt: string, surface: string, method: string, text: string, mentions: boolean) => withTenant(orgA, (db) => db.query(
      "INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,$5,$6,'ok',1,now(),$7,'[]',$8)",
      [orgA, proj, cohort, prompt, surface, method, text, JSON.stringify({ mentions: [], mentionsBrand: mentions, citedDomains: [], extractor: "rules-v1" })]), pool);
    await ins(p1!, "chatgpt", "ai_interface", "Acme is a reliable CRM for small teams and easy to set up.", true);
    await ins(p2!, "chatgpt", "ai_interface", "Rival is the market leader.", false);
    await ins(p1!, "gemini", "ai_model_api", "Acme is a reliable CRM for small teams.", true);
    expect((await http.get(`/api/projects/${proj}/ai/perception`).set(as(A, orgA))).body.series).toBeNull();     // nothing analysed yet: unknown
    expect((await httpOff.post(`/api/projects/${proj}/ai/perception`).set(as(A, orgA))).status).toBe(503);
    reply = JSON.stringify({ sentiment: "positive", recommended: true, descriptors: ["reliable CRM for small teams", "cheapest on the market"] });
    const r = await http.post(`/api/projects/${proj}/ai/perception`).set(as(A, orgA));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ analysed: 2, failed: 0 });
    expect(lastPrompt).toContain("Acme");
    const g = (await httpOff.get(`/api/projects/${proj}/ai/perception`).set(as(A, orgA))).body;     // reading needs no model
    expect(g.series).toHaveLength(2);                                                                    // interface and model_api stay separate
    for (const s of g.series) { expect(s.answers).toBe(1); expect(s.topDescriptors.map((d: { phrase: string }) => d.phrase)).toEqual(["reliable crm for small teams"]); }
    expect((await http.post(`/api/projects/${proj}/ai/perception`).set(as(A, orgA))).body.analysed).toBe(0);   // idempotent per answer+version
    reply = "not json";
    expect((await http.get(`/api/projects/${proj}/ai/perception`).set(as(B, orgB))).status).toBe(404);
    expect((await withTenant(orgB, (db) => db.query("SELECT count(*)::int n FROM ai_perceptions"), pool)).rows[0].n).toBe(0);
  });
});
