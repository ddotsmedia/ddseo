import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: foundations-first roadmap, exportable checklist, rolling AI view", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string, empty: string;
  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("db-a"); B = await mk("db-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Dash A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Dash B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "d", rootUrl: "https://dash-a.test/" })).body.id;
    empty = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "e", rootUrl: "https://dash-empty.test/" })).body.id;
    await withTenant(orgA, async (db) => {
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',9,1,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id;
      const f = (rule: string, sev: string, n: number, title: string) => db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,$3,1,$4,$3,0.9,$5,$6,$6,$7)", [orgA, proj, rule, sev, n, run, JSON.stringify({ title })]);
      await f("title-missing", "medium", 30, "Pages without a title"); await f("http-error-status", "high", 4, "Pages returning errors"); await f("schema-json-invalid", "high", 8, "Invalid, \"quoted\" structured data"); await f("meta-description-missing", "low", 50, "No description"); await f("redirect-chain", "high", 6, "=Redirect chains");
      const cohort = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, version, lang, region, collection_policy) VALUES ($1,$2,'c',1,'en','ae','{}') RETURNING id", [orgA, proj])).rows[0].id;
      const pr = (await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,'best crm','customer') RETURNING id", [orgA, cohort])).rows[0].id;
      const ans = (ago: number, mention: boolean, cited: string[], surface = "chatgpt") => db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,$5,'ai_interface','ok',1,now() - ($6 || ' days')::interval,'t','[]',$7)", [orgA, proj, cohort, pr, surface, String(ago), JSON.stringify({ mentions: [], mentionsBrand: mention, citedDomains: cited, extractor: "rules-v1" })]);
      await ans(1, true, ["dash-a.test"]); await ans(1, false, ["x.test"]); await ans(3, true, ["www.dash-a.test"]); await ans(2, false, [], "gemini");
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("roadmap: foundations first, no score; null before any crawl; isolated", async () => {
    expect((await http.get(`/api/projects/${empty}/roadmap`).set(as(A, orgA))).body.phases).toBeNull();
    const r = (await http.get(`/api/projects/${proj}/roadmap`).set(as(A, orgA))).body;
    expect(r.phases.map((p: { phase: string }) => p.phase)).toEqual(["foundations", "technical", "answers", "content"]);
    expect(r.phases[0].items.map((i: { ruleId: string }) => i.ruleId)).toEqual(["http-error-status"]);
    expect(r.phases[1].items.map((i: { ruleId: string }) => i.ruleId)).toEqual(["redirect-chain"]); expect(r.phases[2].items[0].ruleId).toBe("schema-json-invalid");
    expect((await http.get(`/api/projects/${proj}/roadmap`).set(as(B, orgB))).status).toBe(404);
  });

  it("checklist: JSON and a CSV download (quotes escaped, formula starters neutralised); low severity excluded", async () => {
    const j = (await http.get(`/api/projects/${proj}/checklist`).set(as(A, orgA))).body.rows;
    expect(j.map((x: { rule: string }) => x.rule)).toEqual(["schema-json-invalid", "redirect-chain", "http-error-status", "title-missing"]);
    const c = await http.get(`/api/projects/${proj}/checklist?format=csv`).set(as(A, orgA));
    expect(c.headers["content-type"]).toMatch(/text\/csv/); expect(c.headers["content-disposition"]).toMatch(/attachment/);
    expect(c.text.split("\r\n")[0]).toBe("severity,rule,issue,pagesAffected,status");
    expect(c.text).toContain('"Invalid, ""quoted"" structured data"'); expect(c.text).toContain("'=Redirect chains");
    expect((await http.get(`/api/projects/${proj}/checklist?format=csv`).set(as(B, orgB))).status).toBe(404);
  });

  it("rolling AI view: one series per surface (never merged); days without answers are unknown; citations match the own domain incl. www", async () => {
    expect((await http.get(`/api/projects/${empty}/ai-rolling`).set(as(A, orgA))).body.series).toBeNull();
    const r = (await http.get(`/api/projects/${proj}/ai-rolling?days=28`).set(as(A, orgA))).body;
    expect(r.series.map((s: { surface: string }) => s.surface).sort()).toEqual(["chatgpt", "gemini"]);
    const chat = r.series.find((s: { surface: string }) => s.surface === "chatgpt").days;
    expect(chat).toHaveLength(28);
    const withData = chat.filter((x: { answers: number }) => x.answers > 0);
    expect(withData.map((x: { answers: number; mentionRate: number; citationRate: number }) => [x.answers, x.mentionRate, x.citationRate])).toEqual([[1, 1, 1], [2, 0.5, 0.5]]);
    expect(chat.filter((x: { answers: number }) => x.answers === 0).every((x: { mentionRate: number | null }) => x.mentionRate === null)).toBe(true);
    expect((await http.get(`/api/projects/${proj}/ai-rolling`).set(as(B, orgB))).status).toBe(404);
  });
});
