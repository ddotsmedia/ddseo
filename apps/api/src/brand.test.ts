import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: brand facts, GEO insights, templates (isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string, cohort: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} }, collectQueue: { async enqueue() {} }, rankQueue: { async enqueue() {} }, aiQueue: { async enqueue() {} } });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("br-a"), await signUp("br-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Br A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Br B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://ddots.ae/" })).body.id;
    await withTenant(orgA, (db) => db.query("INSERT INTO competitors (org_id, project_id, domain) VALUES ($1,$2,'rival.test')", [orgA, proj]), pool);
    cohort = (await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send({ name: "c", lang: "en", region: "AE", prompts: ["best seo agency", "seo pricing dubai"], aliases: [{ alias: "Ddotsmedia" }] })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("brand facts: validate, save, publish JSON-LD from supplied fields only", async () => {
    expect((await http.put(`/api/projects/${proj}/brand-facts`).set(as(A, orgA)).send({ name: "", url: "x" })).status).toBe(400);
    expect((await http.get(`/api/projects/${proj}/brand-facts/publish`).set(as(A, orgA))).status).toBe(404);
    const put = await http.put(`/api/projects/${proj}/brand-facts`).set(as(A, orgA)).send({ name: "Ddotsmedia", url: "https://ddots.ae/", services: ["SEO"], locations: ["Dubai"], priceFrom: { amount: 1500, currency: "AED" }, sameAs: ["https://x.com/ddots"] });
    expect(put.status).toBe(200);
    const pub = (await http.get(`/api/projects/${proj}/brand-facts/publish`).set(as(A, orgA))).body;
    expect(pub.jsonLd).toMatchObject({ "@type": "LocalBusiness", name: "Ddotsmedia", sameAs: ["https://x.com/ddots"] });
    expect(pub.jsonLd).not.toHaveProperty("telephone");
    expect(pub.llmsTxt).toContain("# Ddotsmedia");
  });

  it("insights: citation map, gaps, journey and candidate fact flags from stored answers", async () => {
    const prompts = await withTenant(orgA, async (db) => (await db.query("SELECT id, text FROM prompts WHERE cohort_id = $1", [cohort])).rows, pool);
    const pid = (txt: string) => prompts.find((p: { text: string }) => p.text === txt).id as string;
    const ins = (prompt: string, text: string, ext: unknown) => withTenant(orgA, (db) => db.query(
      `INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,'chatgpt','ai_interface','ok',1,now(),$5,'[]',$6)`, [orgA, proj, cohort, pid(prompt), text, JSON.stringify(ext)]), pool);
    await ins("best seo agency", "Rival Co is great.", { mentions: [], mentionsBrand: false, citedDomains: ["rival.test", "reddit.com"] });
    await ins("seo pricing dubai", "Ddotsmedia starts from AED 900.", { mentions: ["Ddotsmedia"], mentionsBrand: true, citedDomains: ["ddots.ae"] });
    const r = (await http.get(`/api/cohorts/${cohort}/insights`).set(as(A, orgA))).body;
    expect(r.citationGaps).toEqual([{ prompt: "best seo agency", citedCompetitors: ["rival.test"] }]);
    expect(r.citationSources.owned[0].domain).toBe("ddots.ae");
    expect(r.journey.decision).toMatchObject({ answers: 1, mentioned: 1 });
    expect(r.factFlags).toHaveLength(1);
    expect(r.factFlags[0]).toMatchObject({ reason: "price_mismatch", state: "candidate" });
  });

  it("templates need category, audience and lang", async () => {
    expect((await http.get("/api/prompt-templates?category=seo&audience=startups&lang=en").set(as(A, orgA))).body.prompts[0]).toBe("best seo for startups");
    expect((await http.get("/api/prompt-templates?category=seo").set(as(A, orgA))).status).toBe(400);
  });

  it("org B cannot read or write org A's facts or insights", async () => {
    expect((await http.get(`/api/projects/${proj}/brand-facts`).set(as(B, orgB))).status).toBe(404);
    expect((await http.put(`/api/projects/${proj}/brand-facts`).set(as(B, orgB)).send({ name: "x", url: "https://x.test/" })).status).toBe(404);
    expect((await http.get(`/api/cohorts/${cohort}/insights`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/brand-facts/publish`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/brand-facts`).set(as(B, orgA))).status).toBe(403);
  });
});
