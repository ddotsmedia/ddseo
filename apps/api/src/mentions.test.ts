import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import type { Mention, ProviderResult } from "@ddseo/providers";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: unlinked mentions and reputation (estimated)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const seen: string[] = [];
  let data: Mention[] | null = null;
  let app: Awaited<ReturnType<typeof createApp>>, off: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpOff: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    const base = { queue: q, collectQueue: q, rankQueue: q, aiQueue: q };
    app = await createApp(pool, { ...base, mentions: async (brand, own) => { seen.push(`${brand}|${own}`); return { data, status: data ? "ok" : "no_data", infoClass: "estimated", source: "dataforseo", endpoint: "content_analysis", method: "provider_labs", methodology: "modelled", observedAt: new Date(), costUnits: 1, costUsd: 0.02, chargeRef: "m-" + randomUUID() } as ProviderResult<Mention[]>; } });
    off = await createApp(pool, { ...base, mentions: null });
    await app.init(); await off.init(); http = request(app.getHttpServer()); httpOff = request(off.getHttpServer());
    A = await mk("mn-a"); B = await mk("mn-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Mentions A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Mentions B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "Acme Co", rootUrl: "https://www.acme-m.test/" })).body.id;
    await withTenant(orgA, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [orgA, new Date().toISOString().slice(0, 7) + "-01"]), pool);
  });
  afterAll(async () => { await app.close(); await off.close(); await pool.end(); });

  it("503 without credentials; with a backlink snapshot, sites already linking are not 'unlinked'; without one link status is unknown", async () => {
    expect((await httpOff.post(`/api/projects/${proj}/mentions/refresh`).set(as(A, orgA))).status).toBe(503);
    expect((await http.get(`/api/projects/${proj}/mentions`).set(as(A, orgA))).body.mentions).toBeNull();
    data = [{ url: "https://news.test/a", domain: "news.test", title: "A", sentiment: "negative" }, { url: "https://blog.test/b", domain: "blog.test", title: null, sentiment: null }];
    const r = await http.post(`/api/projects/${proj}/mentions/refresh`).set(as(A, orgA));
    expect(r.status).toBe(201); expect(seen[0]).toBe("Acme Co|acme-m.test");
    let g = (await http.get(`/api/projects/${proj}/mentions`).set(as(A, orgA))).body.mentions;
    expect(g).toMatchObject({ total: 2, unlinked: 0, linkStatusUnknown: 2, sentiment: { negative: 1, unknown: 1 } });   // no backlink snapshot yet
    expect((await http.post(`/api/projects/${proj}/mentions/refresh`).set(as(A, orgA))).body.message).toMatch(/tomorrow/);
    await withTenant(orgA, (db) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, status, value) VALUES ($1,$2,'backlink_snapshot','acme-m.test','estimated','dataforseo','provider_labs','m',now() - interval '1 hour','ok',$3)", [orgA, proj, JSON.stringify({ domains: [{ domain: "news.test" }], links: [] })]), pool);
    expect((await http.get(`/api/projects/${proj}/mentions`).set(as(A, orgA))).status).toBe(200);
    expect((await http.get(`/api/projects/${proj}/mentions`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/mentions/refresh`).set(as(B, orgB))).status).toBe(404);
  });

  it("reputation: alert when recent negative share rises above the brand's own baseline; reviews and accuracy are null without data", async () => {
    const rep0 = (await http.get(`/api/projects/${proj}/reputation`).set(as(A, orgA))).body;
    expect(rep0.reviews).toBeNull(); expect(rep0.brandAccuracy).toBeNull();
    await withTenant(orgA, async (db) => {
      const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
      const ins = (id: string, at: string, s: string) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, status, value) VALUES ($1,$2,'unlinked_mention',$3,'estimated','dataforseo','provider_labs','m',$4,'ok',$5)", [orgA, proj, id, at, JSON.stringify({ sentiment: s, linked: null })]);
      for (let i = 0; i < 12; i++) await ins(`https://old.test/${i}`, ago(60 + i), i < 1 ? "negative" : "positive");
      for (let i = 0; i < 6; i++) await ins(`https://new.test/${i}`, ago(3 + (i % 3)), i < 3 ? "negative" : "positive");
      await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'review_summary','google','observed','google','connector_api',now(),'ok',$3)", [orgA, proj, JSON.stringify({ platform: "google", rating: 4.4, count: 80 })]);
    }, pool);
    const rep = (await http.get(`/api/projects/${proj}/reputation`).set(as(A, orgA))).body;
    expect(rep.mentionSentiment).toMatchObject({ alert: true, recent: 7 });
    expect(rep.reviews.platforms[0]).toMatchObject({ platform: "google", rating: 4.4, ratingChange: null });
    expect((await http.get(`/api/projects/${proj}/reputation`).set(as(B, orgB))).status).toBe(404);
  });
});
