import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", KEY = Buffer.alloc(32, 5), H = "https://ca-a.test";

d("api: content AI actions, coverage matrix, WordPress drafts", () => {
  const pool = new pg.Pool({ connectionString: url });
  let reply = "";
  const wpCalls: { url: string; body: any }[] = [];
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, {
      queue: q, collectQueue: q, rankQueue: q, aiQueue: q, summaryLlm: { model: "fake", call: async () => reply },
      google: { cfg: null, fetchFn: fetch, key: () => KEY },
      profile: { fetchHtml: async (u) => (u.includes("rival") ? `<h2>Pricing plans</h2><h3>Reviews</h3>` : u.includes("down") ? null : `<h2>Plans overview</h2>`) },
      wp: { fetchFn: (async (u: string, init: RequestInit) => { wpCalls.push({ url: u, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ id: 7, status: "draft" }), { status: 201 }); }) as unknown as typeof fetch },
    });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("ca-a"); B = await mk("ca-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "CA A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "CA B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "ca", rootUrl: `${H}/` })).body.id;
    await withTenant(orgA, async (db) => {
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',10,2,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id;
      await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, title, meta_description, h1, outlinks, page_signals, fetched_at) VALUES ($1,$2,$3,1,'ok','text/html','CRM software','A page',$4,'{}',$5,now())", [orgA, run, `${H}/crm`, ["CRM software"], JSON.stringify({ wordCount: 700 })]);
      const items = [1, 2, 3, 4].map((i) => ({ type: "organic", rank: i, url: `https://rival${i}.test/crm`, domain: `rival${i}.test`, title: `CRM pricing guide for startups ${i}` })).concat([{ type: "people_also_ask", rank: 0, url: "", domain: "", title: "How much does a CRM cost?" } as never]);
      await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank','crm software','observed','dataforseo','provider_serp',now(),'ok',$3)", [orgA, proj, JSON.stringify({ rank: 6, url: `${H}/crm`, items })]);
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("brief: needs stored results; PAA questions and must-cover terms are checked against the stored inputs", async () => {
    expect((await http.post(`/api/projects/${proj}/ai/brief`).set(as(A, orgA)).send({ keyword: "unknown kw" })).body.message).toMatch(/Run rank tracking/);
    reply = JSON.stringify({ title: "CRM pricing guide", audience: "Founders", outline: [{ heading: "Plans", points: ["Compare tiers"] }], questions: ["How much does a CRM cost?", "Invented?"], mustCover: ["pricing", "startups", "quantum"] });
    const r = await http.post(`/api/projects/${proj}/ai/brief`).set(as(A, orgA)).send({ keyword: "crm software" });
    expect(r.status).toBe(201); expect(r.body.infoClass).toBe("generated");
    expect(r.body.result.questions).toEqual(["How much does a CRM cost?"]); expect(r.body.result.mustCover).toEqual(["pricing", "startups"]);
    expect(r.body.evidence.paa).toEqual(["How much does a CRM cost?"]);
    expect((await http.post(`/api/projects/${proj}/ai/brief`).set(as(B, orgB)).send({ keyword: "crm software" })).status).toBe(404);
  });

  it("brief from a cluster merges every member's stored evidence; a member without a result is left out; the lead keyword needs one", async () => {
    await withTenant(orgA, async (db) => {
      const items = [1, 2, 3].map((i) => ({ type: "organic", rank: i, url: `https://other${i}.test/crm`, domain: `other${i}.test`, title: `Best CRM tools for agencies ${i}` })).concat([{ type: "people_also_ask", rank: 0, url: "", domain: "", title: "What is the best CRM tool?" }] as never);
      await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank','crm tools','observed','dataforseo','provider_serp',now(),'ok',$3)", [orgA, proj, JSON.stringify({ rank: null, url: null, items })]);
    }, pool);
    reply = JSON.stringify({ title: "CRM guide", audience: "Founders", outline: [{ heading: "Tools", points: ["Compare"] }], questions: ["What is the best CRM tool?"], mustCover: ["crm"] });
    const r = await http.post(`/api/projects/${proj}/ai/brief`).set(as(A, orgA)).send({ keyword: "crm software", cluster: ["crm software", "crm tools", "crm nothing stored"] });
    expect(r.status).toBe(201); expect(r.body.infoClass).toBe("generated");
    expect(r.body.evidence.cluster).toEqual(["crm software", "crm tools", "crm nothing stored"]);
    expect(r.body.evidence.titles.some((x: string) => x.includes("agencies"))).toBe(true);
    expect(r.body.evidence.paa).toContain("What is the best CRM tool?");
    expect(r.body.result.questions).toEqual(["What is the best CRM tool?"]);
    expect((await http.post(`/api/projects/${proj}/ai/brief`).set(as(A, orgA)).send({ cluster: ["nothing a", "nothing b"] })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/ai/brief`).set(as(B, orgB)).send({ cluster: ["crm software", "crm tools"] })).status).toBe(404);
  });

  it("title/meta: only length-valid options survive; content upgrade only uses missing terms", async () => {
    const good = { title: "CRM software pricing for small teams", description: "Compare CRM software plans and pricing for small teams, with what each tier includes and who it suits best." };
    reply = JSON.stringify([good, { title: "Too short", description: "x" }, { ...good, title: "CRM software pricing for small teams" }]);
    const r = await http.post(`/api/projects/${proj}/ai/title-meta`).set(as(A, orgA)).send({ keyword: "crm software", url: `${H}/crm` });
    expect(r.status).toBe(201); expect(r.body.result).toEqual([good]);
    expect((await http.post(`/api/projects/${proj}/ai/title-meta`).set(as(A, orgA)).send({ keyword: "x", url: `${H}/nope` })).body.message).toMatch(/not found in your last crawl/);
    reply = "garbage";
    expect((await http.post(`/api/projects/${proj}/ai/title-meta`).set(as(A, orgA)).send({ keyword: "crm software", url: `${H}/crm` })).status).toBe(502);
    reply = JSON.stringify([{ section: "Pricing tiers", reason: "Top pages explain pricing", addTerms: ["pricing", "bitcoin"] }]);
    const u = await http.post(`/api/projects/${proj}/ai/content-upgrade`).set(as(A, orgA)).send({ keyword: "crm software" });
    expect(u.status).toBe(201); expect(u.body.result[0].addTerms).toEqual(["pricing"]); expect(u.body.evidence.missingTerms).toContain("startups");
    expect((await http.get(`/api/projects/${proj}/ai/outputs?kind=brief`).set(as(A, orgA))).body).toHaveLength(2);
  });

  it("coverage matrix: deterministic from the headings of your page and up to 3 stored competitors; unreachable pages are reported", async () => {
    const r = (await http.get(`/api/projects/${proj}/coverage-matrix?keyword=crm%20software`).set(as(A, orgA))).body;
    expect(r.matrix.pages).toHaveLength(4);
    expect(r.matrix.rows.find((x: { term: string }) => x.term === "pricing")).toMatchObject({ covered: [false, true, true, true] });
    expect((await http.get(`/api/projects/${proj}/coverage-matrix?keyword=none`).set(as(A, orgA))).body.matrix).toBeNull();
    expect((await http.get(`/api/projects/${proj}/coverage-matrix?keyword=crm%20software`).set(as(B, orgB))).status).toBe(404);
  });

  it("WordPress: https and own-domain only, credentials stored encrypted, drafts only, never published", async () => {
    expect((await http.post(`/api/projects/${proj}/connectors/wordpress`).set(as(A, orgA)).send({ siteUrl: "http://ca-a.test", username: "e", appPassword: "abcdefgh12" })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/connectors/wordpress`).set(as(A, orgA)).send({ siteUrl: "https://other.test", username: "e", appPassword: "abcdefgh12" })).body.message).toMatch(/your project's domain/);
    expect((await http.post(`/api/projects/${proj}/wordpress/draft`).set(as(A, orgA)).send({ title: "T", html: "<p>x</p>" })).body.message).toMatch(/Connect your WordPress/);
    const c = await http.post(`/api/projects/${proj}/connectors/wordpress`).set(as(A, orgA)).send({ siteUrl: "https://ca-a.test", username: "editor", appPassword: "abcd efgh ijkl" });
    expect(c.status).toBe(201); expect(JSON.stringify(c.body)).not.toContain("abcd");
    const raw = (await withTenant(orgA, (db) => db.query("SELECT token_ciphertext FROM connectors WHERE id = $1", [c.body.id]), pool)).rows[0].token_ciphertext as Buffer;
    expect(raw.toString("latin1")).not.toContain("abcd efgh");
    const r = await http.post(`/api/projects/${proj}/wordpress/draft`).set(as(A, orgA)).send({ title: "CRM guide", html: "<p>Hello</p><script>alert(1)</script>", status: "publish" });
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ status: "draft_created", postId: 7, published: false });
    expect(wpCalls[0]!.body.status).toBe("draft"); expect(wpCalls[0]!.body.content).not.toContain("<script");
    expect((await http.get(`/api/projects/${proj}/wordpress`).set(as(A, orgA))).body).toEqual({ connected: true, site: "https://ca-a.test" });
    expect((await http.post(`/api/projects/${proj}/wordpress/draft`).set(as(B, orgB)).send({ title: "T", html: "x" })).status).toBe(400);
  });
});
