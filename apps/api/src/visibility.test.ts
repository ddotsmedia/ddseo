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

d("api: AEO, prompt tracker gaps, citation opportunities, visibility, presence (tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, projA: string, projB: string, cohort: string;
  const obs = (org: string, proj: string, id: string, status: string, at: string, value: unknown) => withTenant(org, (db) => db.query(
    "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, geo, lang, device_or_surface, status, value) VALUES ($1,$2,'keyword_rank',$3,'observed','dataforseo','provider_serp',$4,'AE','en','desktop',$5,$6)",
    [org, proj, id, at, status, value === null ? null : JSON.stringify(value)]), pool);

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} } as CrawlQueue, collectQueue: { async enqueue() {} } as CollectQueue });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("vis-a"), await signUp("vis-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Vis A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Vis B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://vis.test/" })).body.id;
    projB = (await http.post("/api/projects").set(as(B, orgB)).send({ name: "s", rootUrl: "https://visb.test/" })).body.id;
    await http.post(`/api/projects/${projA}/competitors`).set(as(A, orgA)).send({ domain: "rival.test" });
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("no data yet: every table is null (unknown), never zero", async () => {
    for (const p of ["aeo", "search-visibility", "where-you-appear", "citation-opportunities"]) {
      const r = (await http.get(`/api/projects/${projA}/${p}`).set(as(A, orgA))).body;
      expect(r.info_class).toBe("observed");
      for (const k of ["questions", "tree", "snippets", "aio", "pages", "topics", "opportunities"]) if (k in r) expect(r[k]).toBeNull();
    }
  });

  it("AEO: questions, PAA tree, snippet opportunities rank 2-10, AI Overview citation, CSV", async () => {
    const set = await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "seo services", keywords: [{ text: "seo dubai", lang: "en" }, { text: "seo cost", lang: "en" }], devices: ["desktop"] });
    expect(set.status).toBe(201);
    const items = (rank: number, snippet: string) => [
      { rank, type: "organic", domain: "vis.test", url: "https://vis.test/a" },
      { rank: 0, type: "featured_snippet", domain: snippet, url: `https://${snippet}/s` },
      { rank: 2, type: "people_also_ask", title: "What is SEO?", sources: [{ url: "https://x.test/", domain: "x.test" }] },
      { rank: 2, type: "people_also_ask", title: "How much is SEO?" },
      { rank: 1, type: "ai_overview", sources: [{ url: "https://vis.test/a", domain: "vis.test" }] },
    ];
    await obs(orgA, projA, "seo dubai", "ok", "2026-12-01T01:00:00Z", { rank: 4, url: "https://vis.test/a", items: items(4, "rival.test") });
    await obs(orgA, projA, "seo cost", "failed", "2026-12-01T01:00:00Z", null);
    const r = (await http.get(`/api/projects/${projA}/aeo`).set(as(A, orgA))).body;
    expect(r.questions.map((q: { question: string }) => q.question).sort()).toEqual(["How much is SEO?", "What is SEO?"]);
    expect(r.questions.find((q: { question: string }) => q.question === "What is SEO?")).toMatchObject({ ownAnswered: false, topic: "seo services" });
    expect(r.questions.find((q: { question: string }) => q.question === "How much is SEO?").ownAnswered).toBeNull();
    expect(r.tree).toHaveLength(1);
    expect(r.snippets.opportunities).toEqual([expect.objectContaining({ keyword: "seo dubai", ownRank: 4, snippetDomain: "rival.test" })]);
    expect(r.aio).toMatchObject({ shown: 1, citesYou: 1, checked: 1 });   // the failed check is not counted
    expect(r.evidence).toEqual({ searchesChecked: 1, searchesTracked: 2 });
    const csv = await http.get(`/api/projects/${projA}/aeo?format=csv&table=snippets`).set(as(A, orgA));
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain("rival.test");
    expect((await http.get(`/api/projects/${projA}/aeo?format=csv`).set(as(A, orgA))).text).toContain("What is SEO?");
  });

  it("answer-ready checklist per crawled page: unknown signals are not failures", async () => {
    const run = (await withTenant(orgA, (db) => db.query("INSERT INTO crawl_runs (org_id, project_id, status, rule_version, max_pages, max_depth, pages_crawled, finished_at) VALUES ($1,$2,'completed','t',10,2,1,now()) RETURNING id", [orgA, projA]), pool)).rows[0].id;
    await withTenant(orgA, (db) => db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, status_code, fetch_status, title, schema_blocks, page_signals, fetched_at) VALUES ($1,$2,'https://vis.test/a',0,200,'ok','Hello','[{\"valid\":true,\"types\":[\"FAQPage\"]}]','{\"questionHeadings\":2,\"questionAnswerWords\":[40],\"wordCount\":900}',now())", [orgA, run]), pool);
    const r = (await http.get(`/api/projects/${projA}/aeo`).set(as(A, orgA))).body;
    const checks = Object.fromEntries(r.pages[0].checks.map((c: { id: string; state: string }) => [c.id, c.state]));
    expect(checks).toMatchObject({ "question-headings": "pass", "short-answer": "pass", "faq-schema": "pass", author: "unknown", dated: "unknown" });
    expect(r.pages[0].counts.unknown).toBeGreaterThan(0);
    expect((await http.get(`/api/projects/${projA}/aeo?format=csv&table=pages`).set(as(A, orgA))).text).toContain("A heading phrased as a question");
  });

  it("prompt lists: topic + schedule, add prompts makes a new version, suggestions from keywords and questions", async () => {
    const c = await http.post(`/api/projects/${projA}/cohorts`).set(as(A, orgA)).send({ name: "core", lang: "en", region: "AE", topic: "seo services", schedule: "weekly", prompts: ["best seo agency in dubai"], aliases: [{ alias: "Vis", script: "latin" }] });
    expect(c.status).toBe(201);
    cohort = c.body.id;
    expect((await http.post(`/api/projects/${projA}/cohorts`).set(as(A, orgA)).send({ name: "bad", lang: "en", region: "AE", schedule: "hourly", prompts: ["x"], aliases: [{ alias: "Vis" }] })).status).toBe(400);
    expect((await http.patch(`/api/cohorts/${cohort}`).set(as(A, orgA)).send({ schedule: "off" })).status).toBe(200);
    expect((await http.patch(`/api/cohorts/${cohort}`).set(as(A, orgA)).send({})).status).toBe(400);
    expect((await http.patch(`/api/cohorts/${cohort}`).set(as(B, orgB)).send({ schedule: "daily" })).status).toBe(404);
    expect((await http.patch(`/api/cohorts/${cohort}`).set(as(A, orgA)).send({ schedule: "weekly" })).status).toBe(200);
    const s = (await http.get(`/api/cohorts/${cohort}/suggestions`).set(as(A, orgA))).body;
    expect(s.info_class).toBe("generated");
    const texts = s.suggestions.map((x: { text: string }) => x.text);
    expect(texts).toContain("What is SEO?");
    expect(texts).toContain("What are the best seo dubai in the UAE?");
    expect(texts).not.toContain("best seo agency in dubai");
    const add = await http.post(`/api/cohorts/${cohort}/prompts`).set(as(A, orgA)).send({ prompts: ["What is SEO?", "best seo agency in dubai"] });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({ version: 2, added: 1 });
    cohort = add.body.id;
    const list = (await http.get(`/api/projects/${projA}/cohorts`).set(as(A, orgA))).body;
    expect(list[0]).toMatchObject({ version: 2, prompts: 2, topic: "seo services", schedule: "weekly", aliases: ["Vis"] });
    expect((await http.post(`/api/cohorts/${cohort}/prompts`).set(as(B, orgB)).send({ prompts: ["x"] })).status).toBe(404);
    expect((await http.get(`/api/cohorts/${cohort}/suggestions`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/cohorts/${cohort}/history`).set(as(B, orgB))).status).toBe(404);
  });

  it("answers: sentiment (generated), answer history diff, citation opportunities, outreach status, CSV, visibility, where you appear", async () => {
    const pid = (await withTenant(orgA, (db) => db.query("SELECT id FROM prompts WHERE cohort_id = $1 AND text = 'What is SEO?'", [cohort]), pool)).rows[0].id;
    const ans = (surface: string, at: string, status: string, text: string | null, ext: unknown, cites: string[]) => withTenant(orgA, (db) => db.query(
      "INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,$5,'ai_interface',$6,2,$7,$8,$9,$10)",
      [orgA, projA, cohort, pid, surface, status, at, text, JSON.stringify(cites.map((c) => ({ url: `https://${c}/p`, domain: c }))), ext === null ? null : JSON.stringify(ext)]), pool);
    await ans("chatgpt", "2026-12-01T01:00:00Z", "ok", "Beta is good.", { mentions: ["Beta"], mentionsBrand: false, citedDomains: ["blog.test"] }, ["blog.test"]);
    await ans("chatgpt", "2026-12-08T01:00:00Z", "ok", "Vis is a trusted and excellent agency. Beta too.", { mentions: ["Vis", "Beta"], mentionsBrand: true, citedDomains: ["news.test", "rival.test"] }, ["news.test", "rival.test"]);
    await ans("gemini", "2026-12-08T01:00:00Z", "ok", "Try Beta.", { mentions: ["Beta"], mentionsBrand: false, citedDomains: ["blog.test", "medium.com"] }, ["blog.test", "medium.com"]);
    await ans("claude", "2026-12-08T01:00:00Z", "failed", null, null, []);
    const m = (await http.get(`/api/cohorts/${cohort}/metrics`).set(as(A, orgA))).body;
    const chat = m.series.find((x: { surface: string }) => x.surface === "chatgpt");
    expect(chat.sentiment).toMatchObject({ info_class: "generated", positive: 1, negative: 0, unclear: 0 });
    const h = (await http.get(`/api/cohorts/${cohort}/history`).set(as(A, orgA))).body;
    expect(h.series).toHaveLength(1);
    expect(h.series[0]).toMatchObject({ surface: "chatgpt", answers: 2 });
    expect(h.series[0].diffs[0]).toMatchObject({ brand: "gained", citedAdded: ["news.test", "rival.test"], citedRemoved: ["blog.test"], sentiment: { from: null, to: "positive" } });

    const c = (await http.get(`/api/projects/${projA}/citation-opportunities`).set(as(A, orgA))).body;
    expect(c.opportunities.map((o: { domain: string }) => o.domain).sort()).toEqual(["blog.test", "medium.com", "news.test"]);   // rival and own excluded
    expect(c.opportunities.find((o: { domain: string }) => o.domain === "news.test").competitorsCitedWith).toEqual(["rival.test"]);
    expect((await http.put(`/api/projects/${projA}/citation-outreach`).set(as(A, orgA)).send({ domain: "blog.test", status: "contacted", note: "emailed" })).status).toBe(200);
    expect((await http.put(`/api/projects/${projA}/citation-outreach`).set(as(A, orgA)).send({ domain: "blog.test", status: "later" })).status).toBe(400);
    expect((await http.put(`/api/projects/${projA}/citation-outreach`).set(as(A, orgA)).send({ domain: "not a host", status: "new" })).status).toBe(400);
    expect((await http.get(`/api/projects/${projA}/citation-opportunities`).set(as(A, orgA))).body.opportunities.find((o: { domain: string }) => o.domain === "blog.test")).toMatchObject({ outreach: "contacted", note: "emailed" });
    const csv = await http.get(`/api/projects/${projA}/citation-opportunities?format=csv`).set(as(A, orgA));
    expect(csv.text).toContain("blog.test");
    expect(csv.text).toContain("contacted");

    const v = (await http.get(`/api/projects/${projA}/search-visibility`).set(as(A, orgA))).body;
    expect(v.noCombinedScore).toBe(true);
    const t = v.topics.find((x: { topic: string }) => x.topic === "seo services");
    expect(t.google).toMatchObject({ keywords: 2, checked: 1, top10: 1, best: 4 });
    expect(t.ai.find((x: { surface: string }) => x.surface === "chatgpt")).toMatchObject({ answers: 2, mentions: 1, positive: 1 });
    expect(t.ai.find((x: { surface: string }) => x.surface === "claude")).toBeUndefined();   // failed collection is not an answer
    expect((await http.get(`/api/projects/${projA}/search-visibility?format=csv`).set(as(A, orgA))).text).toContain("AI answers: chatgpt");

    const w = (await http.get(`/api/projects/${projA}/where-you-appear`).set(as(A, orgA))).body;
    const cells = w.topics.find((x: { topic: string }) => x.topic === "seo services").cells;
    expect(cells.google.state).toBe("present");
    expect(cells.aio.state).toBe("present");
    expect(cells.chatgpt.state).toBe("present");
    expect(cells.gemini.state).toBe("missing");
    expect(cells.claude.state).toBe("unknown");
    expect(cells.bing.state).toBe("unknown");   // engine off: unknown, never 0
    expect((await http.get(`/api/projects/${projA}/where-you-appear?format=csv`).set(as(A, orgA))).text).toContain("seo services,chatgpt,present");
  });

  it("platform presence: 10 platforms, sameAs found, manual entries validated, CSV", async () => {
    const r0 = (await http.get(`/api/projects/${projA}/platform-presence`).set(as(A, orgA))).body;
    expect(r0.platforms).toHaveLength(10);
    expect(r0.sameAsKnown).toBe(false);
    expect(r0.platforms.find((p: { id: string }) => p.id === "linkedin")).toMatchObject({ found: null, linkedFromSite: null });
    const put = (platform: string, body: unknown, who = A, org = orgA, proj = projA) => http.put(`/api/projects/${proj}/platform-presence/${platform}`).set(as(who, org)).send(body as object);
    expect((await put("tiktok", { found: false })).status).toBe(200);
    expect((await put("instagram", { found: true, profileUrl: "https://instagram.com/vis", nameOk: true, descriptionOk: false, lastActivity: "2026-11-30" })).status).toBe(200);
    expect((await put("wikidata", { found: true, lastActivity: "2026-11-30" })).status).toBe(400);   // no public activity date there
    expect((await put("instagram", { lastActivity: "2999-01-01" })).status).toBe(400);
    expect((await put("instagram", { profileUrl: "javascript:1" })).status).toBe(400);
    expect((await put("myspace", { found: true })).status).toBe(400);
    expect((await put("website", { found: true })).status).toBe(400);
    expect((await put("facebook", { found: "yes" })).status).toBe(400);
    const r = (await http.get(`/api/projects/${projA}/platform-presence`).set(as(A, orgA))).body;
    expect(r.platforms.find((p: { id: string }) => p.id === "tiktok").found).toBe(false);
    expect(r.platforms.find((p: { id: string }) => p.id === "instagram")).toMatchObject({ found: true, foundBy: "you", nameOk: true, descriptionOk: false, lastActivity: "2026-11-30" });
    expect(r.platforms.find((p: { id: string }) => p.id === "facebook").found).toBeNull();
    expect((await http.get(`/api/projects/${projA}/platform-presence?format=csv`).set(as(A, orgA))).text).toContain("Instagram,yes,you");
  });

  it("other tenants see none of it and cannot write", async () => {
    for (const p of ["aeo", "search-visibility", "where-you-appear", "citation-opportunities", "platform-presence"]) {
      expect((await http.get(`/api/projects/${projA}/${p}`).set(as(B, orgB))).status).toBeGreaterThanOrEqual(403);
      expect((await http.get(`/api/projects/${projB}/${p}`).set(as(B, orgB))).status).toBe(200);
    }
    const mine = (await http.get(`/api/projects/${projB}/platform-presence`).set(as(B, orgB))).body;
    expect(mine.platforms.every((x: { found: boolean | null; id: string }) => x.id === "website" || x.found === null)).toBe(true);
    expect((await http.get(`/api/projects/${projB}/citation-opportunities`).set(as(B, orgB))).body.opportunities).toBeNull();
    expect((await http.get(`/api/projects/${projB}/aeo`).set(as(B, orgB))).body.questions).toBeNull();
    expect((await http.put(`/api/projects/${projA}/platform-presence/tiktok`).set(as(B, orgB)).send({ found: true })).status).toBeGreaterThanOrEqual(403);
    expect((await http.put(`/api/projects/${projB}/platform-presence/tiktok`).set(as(B, orgB)).send({ found: true })).status).toBe(200);
    expect((await http.put(`/api/projects/${projA}/citation-outreach`).set(as(B, orgB)).send({ domain: "x.test", status: "new" })).status).toBeGreaterThanOrEqual(403);
    // composite tenant FK: a row in org B cannot point at org A's project
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO platform_presence (org_id, project_id, platform) VALUES ($1,$2,'x')", [orgB, projA]), pool)).rejects.toThrow();
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO citation_outreach (org_id, project_id, domain) VALUES ($1,$2,'x.test')", [orgB, projA]), pool)).rejects.toThrow();
    expect((await withTenant(orgB, (db) => db.query("SELECT 1 FROM platform_presence WHERE project_id = $1", [projA]), pool)).rowCount).toBe(0);
  });
});
