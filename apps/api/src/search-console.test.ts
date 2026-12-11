import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: Search Console reports (C7b)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const noQ = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  let A: { cookie: string }, B: { cookie: string };
  let orgA: string, orgB: string, projA: string;
  const mk = async (l: string) => {
    const email = `${l}-${randomUUID()}@c7b-test.com`;
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: { cookie: string }, name: string) => (await h.post("/api/orgs").set(as(u)).send({ name })).body.id as string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ } as never);
    await app.init(); h = request(app.getHttpServer());
    A = await mk("c7b-a"); B = await mk("c7b-b");
    orgA = await mkOrg(A, "C7b A"); orgB = await mkOrg(B, "C7b B");
    projA = (await h.post(`/api/projects`).set(as(A, orgA)).send({ name: "a-c7b.test", rootUrl: "https://a-c7b.test/" })).body.id as string;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("a new project: every report is no_data with no rows (missing is not zero)", async () => {
    const res = await h.get(`/api/projects/${projA}/search-console/reports`).set(as(A, orgA));
    expect(res.status).toBe(200);
    expect(res.body.sections.map((s: { key: string }) => s.key)).toEqual(["discover", "sitemaps", "links", "rich_results", "crawl_stats", "manual_actions"]);
    expect(res.body.sections.every((s: { status: string; rows: unknown[] }) => s.status === "no_data" && s.rows.length === 0)).toBe(true);
    const csv = await h.get(`/api/projects/${projA}/search-console/reports/csv?report=discover`).set(as(A, orgA));
    expect(csv.status).toBe(200);
    expect(csv.text).toBe("date,clicks,impressions,ctr,position\n");
  });

  it("stored Discover and sitemap observations show with their labels", async () => {
    await withTenant(orgA, (db) => db.query(
      `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, source_version, status, value)
       VALUES ($1,$2,'gsc_discover_day','https://a-c7b.test/','connected','gsc','connector_api','2026-12-01T00:00:00Z','webmasters-v3','ok','{"clicks":3,"impressions":50,"ctr":0.06,"position":8}')`, [orgA, projA]), pool);
    const res = await h.get(`/api/projects/${projA}/search-console/reports`).set(as(A, orgA));
    const disc = res.body.sections.find((s: { key: string }) => s.key === "discover");
    expect(disc.status).toBe("ok");
    expect(disc.infoClass).toBe("connected");
    expect(disc.rows[0]).toMatchObject({ date: "2026-12-01", clicks: 3 });
    const csv = await h.get(`/api/projects/${projA}/search-console/reports/csv?report=discover`).set(as(A, orgA));
    expect(csv.text).toContain("2026-12-01,3,50,0.06,8");
  });

  it("unknown report is refused", async () => {
    expect((await h.get(`/api/projects/${projA}/search-console/reports/csv?report=nope`).set(as(A, orgA))).status).toBe(400);
  });

  it("cross-tenant: org B cannot read reports or CSV of org A's project", async () => {
    expect((await h.get(`/api/projects/${projA}/search-console/reports`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/search-console/reports/csv?report=discover`).set(as(B, orgB))).status).toBe(404);
  });
});
