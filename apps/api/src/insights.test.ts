import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: search insights from stored observations", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  const org = (rank: number, domain: string) => ({ rank, url: `https://${domain}/p`, domain, type: "organic" });
  const ins = (subject_type: string, subject_id: string, value: unknown, source = "dataforseo", at = new Date()) => withTenant(orgA, (db) => db.query(
    `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,$3,$4,'observed',$5,'provider_serp',$6,'ok',$7)`,
    [orgA, proj, subject_type, subject_id, source, at, JSON.stringify(value)]), pool);

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} } });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("in-a"), await signUp("in-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Ins A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Ins B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("an empty project returns empty blocks and null AEO/share (never zeros)", async () => {
    const r = await http.get(`/api/projects/${proj}/search-insights`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ keywordsTracked: 0, clusters: [], cannibalisation: [], decay: [], aeo: null, topTenShare: null });
  });

  it("computes clusters, AEO fractions, zero-click, cannibalisation, mapping and decay from observations", async () => {
    const shared = [org(1, "s1.test"), org(2, "s2.test"), org(3, "s3.test")];
    await ins("keyword_rank", "how much does seo cost", { rank: 4, url: "https://a.test/pricing", items: [{ rank: 1, url: "", domain: "", type: "ai_overview", sources: [{ url: "https://a.test/pricing", domain: "a.test" }] }, ...shared, org(4, "a.test")] });
    await ins("keyword_rank", "seo cost dubai", { rank: null, url: null, items: [...shared, org(5, "x.test")] });
    const at = new Date("2026-12-07T00:00:00Z");
    await ins("gsc_query_page", "q1 :: p1", { query: "how much does seo cost", page: "https://a.test/pricing", clicks: 1, impressions: 900 }, "gsc", at);
    await ins("gsc_query_page", "q1 :: p2", { query: "how much does seo cost", page: "https://a.test/blog/cost", clicks: 0, impressions: 100 }, "gsc", at);
    await ins("url", "https://a.test/old", { clicks: 10 }, "gsc", at);
    await ins("gsc_page_baseline", "3m:https://a.test/old", { page: "https://a.test/old", window: "3m", window_days: 90, clicks: 300 }, "gsc", at);   // 93.3 clicks per 28 days

    const r = (await http.get(`/api/projects/${proj}/search-insights`).set(as(A, orgA))).body;
    expect(r.keywordsTracked).toBe(2);
    expect(r.clusters[0].keywords).toEqual(["how much does seo cost", "seo cost dubai"]);
    expect(r.aeo.aiOverviewPresent).toEqual({ numerator: 1, denominator: 1 });       // only the question keyword is in the cohort
    expect(r.aeo.aiOverviewCitesOwn).toEqual({ numerator: 1, denominator: 1 });
    expect(r.zeroClick.map((z: { query: string }) => z.query)).toEqual(["how much does seo cost"]);
    expect(r.cannibalisation[0].pages).toHaveLength(2);
    expect(r.mapping.find((m: { keyword: string }) => m.keyword === "how much does seo cost")).toMatchObject({ targetUrl: "https://a.test/pricing", source: "gsc" });
    expect(r.decay).toEqual([{ page: "https://a.test/old", baseline: expect.closeTo(93.33, 1), recent: 10, vs: "3m" }]);
    expect(r.topTenShare.counts.owned).toBe(1);
  });

  it("another org gets 404, a non-member 403, signed-out 401", async () => {
    expect((await http.get(`/api/projects/${proj}/search-insights`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/search-insights`).set(as(B, orgA))).status).toBe(403);
    expect((await http.get(`/api/projects/${proj}/search-insights`)).status).toBe(401);
  });
});
