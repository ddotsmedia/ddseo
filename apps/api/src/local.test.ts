import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { GOOGLE_SCOPES, type ProviderResult, type ReviewSummary } from "@ddseo/providers";
import { createApp } from "./app.js";
import type { TaskJobData } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: local SEO (Business Profile, reviews, ranking grids, listing consistency)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: TaskJobData[] = [];
  let nextReview: Partial<ProviderResult<ReviewSummary>> = {};
  let app: Awaited<ReturnType<typeof createApp>>, off: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpOff: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), id: r.body.user.id as string }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: Awaited<ReturnType<typeof mk>>, B: Awaited<ReturnType<typeof mk>>, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    const base = { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, taskQueue: { async enqueue(j: TaskJobData) { jobs.push(j); } } };
    app = await createApp(pool, { ...base, reviews: async (platform) => ({ data: { platform, title: "Acme", rating: 4.4, count: 120 }, status: "ok", infoClass: "estimated", source: "dataforseo", endpoint: "reviews", method: "provider_labs", methodology: "snapshot", observedAt: new Date(), costUnits: 1, costUsd: 0.02, chargeRef: "rv-" + randomUUID(), ...nextReview } as ProviderResult<ReviewSummary>) });
    off = await createApp(pool, { ...base, reviews: null });
    await app.init(); await off.init(); http = request(app.getHttpServer()); httpOff = request(off.getHttpServer());
    A = await mk("lc-a"); B = await mk("lc-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Local A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Local B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "Acme Dental", rootUrl: "https://acme-local.test/" })).body.id;
    await withTenant(orgA, async (db) => {
      await db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [orgA, new Date().toISOString().slice(0, 7) + "-01"]);
      await db.query("INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,$3,$4)", [orgA, proj, JSON.stringify({ name: "Acme Dental", url: "https://acme-local.test", services: [], locations: ["Marina Walk"], phone: "+971 4 123 4567", sameAs: [] }), A.id]);
    }, pool);
  });
  afterAll(async () => { await app.close(); await off.close(); await pool.end(); });

  it("Business Profile sync needs a valid account id and a Google connection that granted the Business scope", async () => {
    expect((await http.post(`/api/projects/${proj}/local/gbp-sync`).set(as(A, orgA)).send({ accountId: "x" })).body.message).toMatch(/digits/);
    expect((await http.post(`/api/projects/${proj}/local/gbp-sync`).set(as(A, orgA)).send({ accountId: "123456" })).body.message).toMatch(/Business Profile access/);
    await withTenant(orgA, (db) => db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'google',$3,'connected')", [orgA, proj, [GOOGLE_SCOPES.gsc, GOOGLE_SCOPES.business]]), pool);
    expect((await http.post(`/api/projects/${proj}/local/gbp-sync`).set(as(A, orgA)).send({ accountId: "123456" })).status).toBe(201);
    expect(jobs.at(-1)).toMatchObject({ kind: "gbp_sync", params: { accountId: "123456" } });
    expect((await http.post(`/api/projects/${proj}/local/gbp-sync`).set(as(B, orgB)).send({ accountId: "123456" })).status).toBe(404);
  });

  it("reviews: 503 without credentials; stored as estimates, budgeted, once a day per platform; failures store no rating", async () => {
    expect((await httpOff.post(`/api/projects/${proj}/local/reviews/refresh`).set(as(A, orgA)).send({ googleKeyword: "Acme Dental Dubai" })).status).toBe(503);
    expect((await http.post(`/api/projects/${proj}/local/reviews/refresh`).set(as(A, orgA)).send({})).body.message).toMatch(/business name/);
    const r = await http.post(`/api/projects/${proj}/local/reviews/refresh`).set(as(A, orgA)).send({ googleKeyword: "Acme Dental Dubai", trustpilotDomain: "acme-local.test" });
    expect(r.body.results.map((x: { status: string }) => x.status)).toEqual(["ok", "ok"]);
    expect((await http.post(`/api/projects/${proj}/local/reviews/refresh`).set(as(A, orgA)).send({ googleKeyword: "Acme" })).body.results[0].status).toBe("refreshed_recently");
    const g = (await http.get(`/api/projects/${proj}/local`).set(as(A, orgA))).body;
    expect(g.reviews.map((x: { platform: string }) => x.platform)).toEqual(["google (public listing)", "trustpilot"]);
    expect(g.reviews[0]).toMatchObject({ rating: 4.4, count: 120, ratingChange: null });
    expect((await withTenant(orgA, (db) => db.query("SELECT count(*)::int n FROM usage_ledger WHERE unit = 'reviews'"), pool)).rows[0].n).toBe(2);
  });

  it("listing consistency and changes come from stored Business Profile snapshots", async () => {
    const listing = (o: object) => ({ locationId: "9", name: "Acme Dental", phone: "+971 4 123 4567", address: "Marina Walk, Dubai", website: "https://acme-local.test", categories: ["Dentist"], hours: "MONDAY 09-18", ...o });
    await withTenant(orgA, async (db) => {
      const ins = (v: object, ago: number) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'gbp_listing','9','connected','google-business-profile','connector_api',now() - ($3 || ' days')::interval,'ok',$4)", [orgA, proj, String(ago), JSON.stringify(v)]);
      await ins(listing({}), 5); await ins(listing({ phone: "+971 4 000 0000", categories: ["Dentist", "Cosmetic dentist"] }), 1);
    }, pool);
    const g = (await http.get(`/api/projects/${proj}/local`).set(as(A, orgA))).body.listing;
    expect(g.changes).toMatchObject({ categoriesAdded: ["Cosmetic dentist"] }); expect(g.changes.changed.map((c: { field: string }) => c.field)).toEqual(["phone"]);
    expect(g.consistency.mismatches).toEqual(["phone"]);
  });

  it("grids: validated, capped, rate-limited, queued with a reproducible layout; results show unknown points separately", async () => {
    expect((await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "", lat: 25, lng: 55 })).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "dentist", lat: 25, lng: 55, size: 4 })).body.message).toMatch(/odd grid size/);
    expect((await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "dentist", lat: 25, lng: 55, size: 9 })).body.message).toMatch(/at most 49/);
    const ok = await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "dentist", lat: 25.2048, lng: 55.2708, size: 3, spacingKm: 2 });
    expect(ok.status).toBe(201); expect(ok.body.points).toBe(9);
    expect(jobs.at(-1)).toMatchObject({ kind: "local_grid", params: { keyword: "dentist", size: 3, businessName: "Acme Dental" } });
    // the worker's results: 2 measured points, 1 failed, the rest still pending
    const runId = ok.body.runId as string;
    await withTenant(orgA, async (db) => {
      const ins = (type: string, id: string, status: string, v: unknown) => db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,$3,$4,'observed','dataforseo','provider_labs',now(),$5,$6)", [orgA, proj, type, id, status, v === null ? null : JSON.stringify(v)]);
      await ins("local_grid_run", runId, "ok", { keyword: "dentist", center: { lat: 25.2048, lng: 55.2708 }, size: 3, spacingKm: 2, businessName: "Acme Dental", points: 9 });
      await ins("local_grid_point", `${runId}:r0c0`, "ok", { rank: 2 }); await ins("local_grid_point", `${runId}:r0c1`, "ok", { rank: null }); await ins("local_grid_point", `${runId}:r0c2`, "failed", null);
    }, pool);
    const g = (await http.get(`/api/projects/${proj}/local`).set(as(A, orgA))).body.grids[0];
    expect(g.summary).toMatchObject({ points: 9, measured: 2, top3Share: 0.5, notFoundShare: 0.5, avgRank: 2 });
    expect(g.cells.filter((c: { state: string }) => c.state === "unknown")).toHaveLength(1); expect(g.cells.filter((c: { state: string }) => c.state === "pending")).toHaveLength(6);
    for (let i = 0; i < 2; i++) await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "k" + i, lat: 25, lng: 55, size: 3 });
    await withTenant(orgA, async (db) => { for (const id of ["x1", "x2"]) await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'local_grid_run',$3,'observed','dataforseo','provider_labs',now(),'ok','{\"keyword\":\"k\",\"center\":{\"lat\":1,\"lng\":1},\"size\":3,\"spacingKm\":1,\"businessName\":\"x\"}')", [orgA, proj, id]); }, pool);
    expect((await http.post(`/api/projects/${proj}/local/grids`).set(as(A, orgA)).send({ keyword: "dentist", lat: 25, lng: 55, size: 3 })).status).toBe(429);
    expect((await http.get(`/api/projects/${proj}/local`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/local/grids`).set(as(B, orgB)).send({ keyword: "dentist", lat: 25, lng: 55, size: 3 })).status).toBe(404);
  });
});
