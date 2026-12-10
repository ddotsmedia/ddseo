import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: content intelligence, link queue, CTA-intent and off-site presence", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: r.body.user.id as string }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: Awaited<ReturnType<typeof mk>>, B: Awaited<ReturnType<typeof mk>>, orgA: string, orgB: string, proj: string, empty: string;
  const H = "https://intel-a.test";

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, profile: { fetchText: async (u) => (u.includes("down") ? null : u.includes("good") ? "Intel LLC +971 4 555 1212 hello@intel.test" : "Some other company") } });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("in-a"); B = await mk("in-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Intel A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Intel B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "i", rootUrl: `${H}/` })).body.id;
    empty = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "e", rootUrl: "https://intel-empty.test/" })).body.id;
    await withTenant(orgA, async (db) => {
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',10,2,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id;
      const pg = (path: string, title: string, out: string[], sig: object) => db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, title, h1, outlinks, page_signals, fetched_at) VALUES ($1,$2,$3,1,'ok','text/html',$4,$5,$6,$7,now())", [orgA, run, H + path, title, [title], out.map((o) => H + o), JSON.stringify(sig)]);
      await pg("/crm-pricing", "CRM pricing for small teams", ["/crm-cost"], { wordCount: 600, timeDatetime: "2026-10-01", ctaCount: 0, formCount: 0, policyLinks: { contact: false } });
      await pg("/crm-cost", "What a CRM costs", [], { wordCount: 400, timeDatetime: "2023-01-01", ctaCount: 1, formCount: 0 });
      await pg("/about", "About", ["/crm-pricing"], { wordCount: 200 });
      const serp = (kw: string, rank: number) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'keyword_rank',$3,'observed','dataforseo','provider_serp',now(),'ok',$4)", [orgA, proj, kw, JSON.stringify({ rank, url: H + "/crm-pricing", items: [1, 2, 3, 4].map((i) => ({ type: "organic", rank: i, url: `https://rival${i}.test/crm`, domain: `rival${i}.test`, title: `CRM pricing guide for startups ${i}` })).concat([{ type: "organic", rank: 5, url: "https://www.g2.com/crm", domain: "g2.com", title: "G2 crm" }, { type: "organic", rank: 6, url: "https://www.youtube.com/x", domain: "youtube.com", title: "yt" }]) })]);
      await serp("crm pricing", 4); await serp("crm cost", 9);
      for (const [query, page, imp] of [["crm pricing", `${H}/crm-pricing`, 900], ["crm cost", `${H}/crm-cost`, 100]] as const)
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gsc_query_page',$3,'connected','gsc','connector_api',now(),'ok',$4)", [orgA, proj, `${query}::${page}`, JSON.stringify({ query, page, impressions: imp, clicks: 5 })]);
      await db.query("INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,$3,$4)", [orgA, proj, JSON.stringify({ name: "Intel LLC", url: H, services: ["crm"], locations: [], phone: "+971 4 555 1212", sameAs: ["https://good.test/intel", "https://bad.test/intel", "https://down.test/intel", "https://www.g2.com/products/intel"] }), A.id]);
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("content intel: inventory + freshness, SERP-cluster link queue, topic coverage, CTA-intent mismatches; null when never crawled; isolated", async () => {
    expect((await http.get(`/api/projects/${empty}/content-intel`).set(as(A, orgA))).body).toMatchObject({ inventory: null, linkQueue: null, ctaIntent: null });
    const r = (await http.get(`/api/projects/${proj}/content-intel`).set(as(A, orgA))).body;
    expect(r.inventory).toMatchObject({ pages: 3, freshness: { fresh: 1, old: 1, undated: 1 } });
    expect(r.linkQueue).toEqual(expect.arrayContaining([expect.objectContaining({ from: `${H}/crm-cost`, to: `${H}/crm-pricing` })]));
    expect(r.linkQueue.some((x: { from: string; to: string }) => x.from === `${H}/crm-pricing` && x.to === `${H}/crm-cost`)).toBe(false);   // already linked
    expect(r.topicCoverage[0].terms.map((t: { term: string }) => t.term)).toContain("startups");
    expect(r.ctaIntent.map((x: { page: string }) => x.page)).toEqual([`${H}/crm-pricing`]);
    expect((await http.get(`/api/projects/${proj}/content-intel`).set(as(B, orgB))).status).toBe(404);
  });

  it("presence: cited and ranking platforms without a brand profile; sameAs consistency with unreachable profiles kept separate", async () => {
    const p = (await http.get(`/api/projects/${proj}/presence`).set(as(A, orgA))).body;
    expect(p.platforms.map((x: { host: string; brandHasProfile: boolean }) => [x.host, x.brandHasProfile])).toEqual([["g2.com", true], ["youtube.com", false]]);
    expect(p.youtube).toMatchObject({ inSameAs: false, serpAppearances: 2 });
    expect((await http.get(`/api/projects/${empty}/presence`).set(as(A, orgA))).body.platforms).toBeNull();
    const c = (await http.post(`/api/projects/${proj}/presence/check-profiles`).set(as(A, orgA))).body;
    expect(c.profiles.map((x: { url: string; status: string; mismatches?: string[] }) => [x.url.split("/")[2], x.status, x.mismatches ?? null])).toEqual([["good.test", "checked", []], ["bad.test", "checked", ["name", "phone"]], ["down.test", "unreachable", null], ["www.g2.com", "checked", ["name", "phone"]]]);
    expect((await http.get(`/api/projects/${proj}/presence`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/presence/check-profiles`).set(as(B, orgB))).status).toBe(404);
  });
});
