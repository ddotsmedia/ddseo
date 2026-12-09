import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", DAY = 86_400_000;

d("api: refresh queue", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  const obs = (subject: string, type: string, status: string, value: unknown, ageDays: number, source = "dataforseo") => withTenant(orgA, (db) => db.query(
    "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,$3,$4,'observed',$5,'t',$6,$7,$8)",
    [orgA, proj, type, subject, source, new Date(Date.now() - ageDays * DAY), status, value === null ? null : JSON.stringify(value)]), pool);
  beforeAll(async () => {
    const noQ = { async enqueue() {} };
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ }); await app.init(); http = request(app.getHttpServer());
    [A, B] = [await mk("a"), await mk("b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "A" })).body.id; orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "p", rootUrl: "https://r.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("empty project: empty queue with inputs reported as missing, never an error", async () => {
    const r = (await http.get(`/api/projects/${proj}/refresh-queue`).set(as(A, orgA))).body;
    expect(r).toMatchObject({ count: 0, items: [], inputs: { pagesWithClicks: 0, keywordsCompared: 0, brandFacts: false } });
  });

  it("rank loss uses the last two successful checks; a failed check in between is not a drop", async () => {
    await obs("alpha", "keyword_rank", "ok", { rank: 3, url: "https://r.test/a" }, 10);
    await obs("alpha", "keyword_rank", "failed", null, 5);
    await obs("alpha", "keyword_rank", "ok", { rank: 4, url: "https://r.test/a" }, 1);
    await obs("beta", "keyword_rank", "ok", { rank: 5, url: "https://r.test/b" }, 10);
    await obs("beta", "keyword_rank", "ok", { rank: 14, url: "https://r.test/b" }, 1);
    await obs("gamma", "keyword_rank", "ok", { rank: 2, url: null }, 1);                      // single check: nothing to compare
    const q = (await http.get(`/api/projects/${proj}/refresh-queue`).set(as(A, orgA))).body;
    expect(q.items.filter((i: { reason: string }) => i.reason === "rank_loss").map((i: { target: string }) => i.target)).toEqual(["https://r.test/b"]);
    expect(q.inputs.keywordsCompared).toBe(3 - 1);                                            // gamma has only one successful check
  });

  it("decay from GSC baselines and outdated claims from AI answers vs confirmed brand facts", async () => {
    await obs("https://r.test/old", "url", "ok", { clicks: 20 }, 1, "gsc");
    await obs("https://r.test/old", "gsc_page_baseline", "ok", { page: "https://r.test/old", window: "3m", window_days: 84, clicks: 300 }, 1, "gsc");   // 100 / month before, 20 now
    const user = (await pool.query("SELECT id FROM users WHERE email LIKE 'a-%' ORDER BY created_at DESC LIMIT 1")).rows[0].id;
    await http.put(`/api/projects/${proj}/brand-facts`).set(as(A, orgA)).send({ name: "R Co", url: "https://r.test", services: [], locations: ["Dubai"], priceFrom: { amount: 99, currency: "AED" }, sameAs: [] });
    const cohort = (await http.post(`/api/projects/${proj}/cohorts`).set(as(A, orgA)).send({ name: "c", lang: "en", region: "AE", prompts: ["price of r co"], aliases: [{ alias: "R Co" }] })).body.id;
    await withTenant(orgA, async (db) => {
      const pid = (await db.query("SELECT id FROM prompts WHERE cohort_id = $1", [cohort])).rows[0].id;
      await db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction) VALUES ($1,$2,$3,$4,'chatgpt','ai_interface','ok',1,now(),$5,'[]','{\"mentions\":[],\"mentionsBrand\":true,\"citedDomains\":[],\"extractor\":\"rules-v2\"}')", [orgA, proj, cohort, pid, "R Co plans start from AED 49 per month."]);
    }, pool);
    void user;
    const q = (await http.get(`/api/projects/${proj}/refresh-queue`).set(as(A, orgA))).body;
    const reasons = q.items.map((i: { reason: string }) => i.reason);
    expect(reasons).toEqual(expect.arrayContaining(["content_decay", "outdated_claim", "rank_loss"]));
    expect(q.items[0].priority).toBeGreaterThanOrEqual(q.items.at(-1).priority);
    expect(q.items.find((i: { reason: string }) => i.reason === "outdated_claim").why).toMatch(/AED 99/);
    expect(q.info_class).toBe("generated");
  });

  it("another tenant cannot read this queue", async () => {
    expect((await http.get(`/api/projects/${proj}/refresh-queue`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/refresh-queue`).set(as(B, orgA))).status).toBe(403);
  });
});
