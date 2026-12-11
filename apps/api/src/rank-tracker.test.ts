import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { CollectQueue, CrawlQueue, RankJobData, RankQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: rank tracker upgrades and keyword map (tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: RankJobData[] = [];
  const rq: RankQueue = { async enqueue(j) { jobs.push(j); } };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, projA: string, projB: string, setA: string;
  const saved = { l: process.env.DFS_LOGIN, p: process.env.DFS_PASSWORD, b: process.env.DDSEO_ENGINE_BING };
  const obs = (org: string, proj: string, type: string, id: string, status: string, at: string, value: unknown, device = "desktop") => withTenant(org, (db) => db.query(
    "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, geo, lang, device_or_surface, status, value) VALUES ($1,$2,$3,$4,'observed','dataforseo','provider_serp',$5,'AE','en',$6,$7,$8)",
    [org, proj, type, id, at, device, status, value === null ? null : JSON.stringify(value)]), pool);
  const ent = (rank: number, domain: string, type = "organic") => ({ rank, domain, url: `https://${domain}/p${rank}`, type });

  beforeAll(async () => {
    delete process.env.DDSEO_ENGINE_BING;
    app = await createApp(pool, { queue: { async enqueue() {} } as CrawlQueue, collectQueue: { async enqueue() {} } as CollectQueue, rankQueue: rq });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("rt-a"), await signUp("rt-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "RT A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "RT B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "s", rootUrl: "https://rt.test/" })).body.id;
    projB = (await http.post("/api/projects").set(as(B, orgB)).send({ name: "s", rootUrl: "https://rtb.test/" })).body.id;
  });
  afterAll(async () => { process.env.DFS_LOGIN = saved.l; process.env.DFS_PASSWORD = saved.p; process.env.DDSEO_ENGINE_BING = saved.b; await app.close(); await pool.end(); });

  it("creates a set with tags, both devices, city and a weekly schedule; validates settings", async () => {
    const r = await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "core", tags: ["brand", "uae"], devices: ["desktop", "mobile"], country: "AE", city: "Dubai", schedule: "weekly", depth: 20, keywords: [{ text: "seo dubai", lang: "en" }, { text: "seo abu dhabi", lang: "en" }] });
    expect(r.status).toBe(201);
    setA = r.body.id;
    for (const bad of [{ tags: "x" }, { devices: ["tablet"] }, { schedule: "hourly" }, { depth: 7 }, { country: "uae" }, { engine: "ask" }])
      expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send({ name: "x", keywords: [{ text: "a", lang: "en" }], ...bad })).status).toBe(400);
    const g = await http.get(`/api/projects/${projA}/rank-tracker`).set(as(A, orgA));
    expect(g.body.sets[0]).toMatchObject({ name: "core", tags: ["brand", "uae"], devices: ["desktop", "mobile"], city: "Dubai", schedule: "weekly", depth: 20, engine: "google" });
    expect(g.body.tags).toEqual(["brand", "uae"]);
  });

  it("non-Google engines are off by default (409) and need their flag", async () => {
    const body = { name: "bing set", engine: "bing", keywords: [{ text: "a", lang: "en" }] };
    const r = await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send(body);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("engine_disabled");
    expect((await http.patch(`/api/projects/${projA}/keyword-sets/${setA}`).set(as(A, orgA)).send({ engine: "youtube" })).status).toBe(409);
    expect((await http.post(`/api/projects/${projA}/rank-check`).set(as(A, orgA)).send({ engine: "yandex" })).status).toBe(409);
    process.env.DDSEO_ENGINE_BING = "on";
    expect((await http.post(`/api/projects/${projA}/keyword-sets`).set(as(A, orgA)).send(body)).status).toBe(201);
    delete process.env.DDSEO_ENGINE_BING;
  });

  it("rank-check passes the set and engine to the queue and counts every device as a lookup", async () => {
    process.env.DFS_LOGIN = "x"; process.env.DFS_PASSWORD = "y";
    const r = await http.post(`/api/projects/${projA}/rank-check`).set(as(A, orgA)).send({ setId: setA });
    expect(r.status).toBe(202);
    expect(r.body.keywords).toBe(4);   // 2 keywords x 2 devices
    expect(jobs.at(-1)).toMatchObject({ projectId: projA, setId: setA });
    expect((await http.post(`/api/projects/${projA}/rank-check`).set(as(A, orgA)).send({ setId: "nope" })).status).toBe(400);
  });

  it("read model: latest rank, change, never-checked mobile, failed check carries no rank, distribution, share of voice, features, URL change", async () => {
    await http.post(`/api/projects/${projA}/competitors`).set(as(A, orgA)).send({ domain: "rival.test" });
    const t1 = "2026-12-01T01:00:00Z", t2 = "2026-12-02T01:00:00Z", t3 = "2026-12-03T01:00:00Z";
    // seo dubai: Google desktop in the market country has no city -> but this set has a city, so it is a variant subject
    const dubai = "seo dubai||google|desktop|AE|Dubai";
    await obs(orgA, projA, "keyword_rank_variant", dubai, "ok", t1, { rank: 7, url: "https://rt.test/a", items: [ent(1, "rival.test"), { rank: 7, domain: "rt.test", url: "https://rt.test/a", type: "organic" }, { rank: 1, type: "ai_overview", sources: [{ url: "https://rt.test/a", domain: "rt.test" }] }] });
    await obs(orgA, projA, "keyword_rank_variant", dubai, "ok", t2, { rank: 4, url: "https://rt.test/b", items: [ent(1, "rival.test"), { rank: 4, domain: "rt.test", url: "https://rt.test/b", type: "organic" }, { rank: 1, type: "ai_overview", sources: [{ url: "https://rt.test/a", domain: "rt.test" }] }] });
    const abu = "seo abu dhabi||google|desktop|AE|Dubai";
    await obs(orgA, projA, "keyword_rank_variant", abu, "ok", t1, { rank: 15, url: "https://rt.test/c", items: [ent(1, "rival.test")] });
    await obs(orgA, projA, "keyword_rank_variant", abu, "failed", t3, null);
    const r = (await http.get(`/api/projects/${projA}/rank-tracker?set=${setA}`).set(as(A, orgA))).body;
    const row = (k: string, dev = "desktop") => r.rows.find((x: { keyword: string; device: string }) => x.keyword === k && x.device === dev);
    expect(row("seo dubai")).toMatchObject({ rank: 4, status: "ok", change: 3, url: "https://rt.test/b" });
    expect(row("seo dubai", "mobile")).toMatchObject({ status: null, rank: null });          // never checked: not a rank
    expect(row("seo abu dhabi")).toMatchObject({ status: "failed", rank: null, url: null, lastOkRank: 15 });
    expect(r.distribution).toMatchObject({ top3: 0, p4_10: 1, p11_20: 0, outside: 0, total: 1 });   // only ok checks count
    expect(r.shareOfVoice.rows.find((x: { own: boolean }) => x.own).share).toBeLessThan(0.5);
    expect(r.shareOfVoice.infoClass).toBe("estimated");
    expect(r.features).toEqual([{ feature: "ai_overview", present: 1, ownIn: 1, of: 1 }]);
    expect(r.urlChanges[0]).toMatchObject({ from: "https://rt.test/a", to: "https://rt.test/b" });
    expect((await http.get(`/api/projects/${projA}/rank-tracker?tag=none`).set(as(A, orgA))).body.rows).toHaveLength(0);
    const h = (await http.get(`/api/projects/${projA}/rank-tracker/history?set=${setA}&keyword=seo%20abu%20dhabi`).set(as(A, orgA))).body;
    expect(h.series.map((s: { status: string; rank: number | null }) => [s.status, s.rank])).toEqual([["ok", 15], ["failed", null]]);
  });

  it("PATCH changes settings; other tenants cannot read, change or chart them", async () => {
    expect((await http.patch(`/api/projects/${projA}/keyword-sets/${setA}`).set(as(A, orgA)).send({ schedule: "off", tags: ["x"] })).status).toBe(200);
    expect((await http.patch(`/api/projects/${projA}/keyword-sets/${setA}`).set(as(A, orgA)).send({})).status).toBe(400);
    expect((await http.patch(`/api/projects/${projB}/keyword-sets/${setA}`).set(as(B, orgB)).send({ schedule: "daily" })).status).toBe(404);
    expect((await http.patch(`/api/projects/${projA}/keyword-sets/${setA}`).set(as(B, orgB)).send({ schedule: "daily" })).status).toBeGreaterThanOrEqual(403);
    expect((await http.get(`/api/projects/${projB}/rank-tracker/history?set=${setA}&keyword=seo%20dubai`).set(as(B, orgB))).status).toBe(404);
    const own = (await http.get(`/api/projects/${projB}/rank-tracker`).set(as(B, orgB))).body;
    expect(own.sets).toHaveLength(0);
    expect(own.rows).toHaveLength(0);
    expect((await http.get(`/api/projects/${projA}/rank-tracker`).set(as(B, orgB))).status).toBeGreaterThanOrEqual(403);
    const sch = (await withTenant(orgA, (db) => db.query("SELECT schedule FROM keyword_sets WHERE id = $1", [setA]), pool)).rows[0];
    expect(sch.schedule).toBe("off");
  });

  it("keyword map: clusters by SERP overlap, page map (manual wins), cannibalisation, tenant-isolated pins", async () => {
    const shared = [1, 2, 3, 4].map((n) => ent(n, `top${n}.test`));
    const own2 = [ent(5, "rt.test"), { ...ent(6, "rt.test"), url: "https://rt.test/other" }];
    await obs(orgA, projA, "keyword_rank", "alpha", "ok", "2026-12-01T01:00:00Z", { rank: 5, url: "https://rt.test/p5", items: [...shared, ...own2] });
    await obs(orgA, projA, "keyword_rank", "beta", "ok", "2026-12-01T01:00:00Z", { rank: null, url: null, items: shared });
    await obs(orgA, projA, "keyword_rank", "gamma", "ok", "2026-12-01T01:00:00Z", { rank: null, url: null, items: [ent(1, "z1.test"), ent(2, "z2.test")] });
    const m = (await http.get(`/api/projects/${projA}/keyword-map`).set(as(A, orgA))).body;
    expect(m.clusters[0].keywords).toEqual(["alpha", "beta"]);
    expect(m.clusters.find((c: { keywords: string[] }) => c.keywords.includes("gamma")).keywords).toEqual(["gamma"]);
    expect(m.mapping.find((x: { keyword: string }) => x.keyword === "alpha")).toMatchObject({ targetUrl: "https://rt.test/p5", source: "serp" });
    expect(m.mapping.find((x: { keyword: string }) => x.keyword === "beta")).toMatchObject({ targetUrl: null, source: null });
    expect(m.cannibalisation.serp).toEqual([{ keyword: "alpha", pages: ["https://rt.test/p5", "https://rt.test/other"] }]);
    expect((await http.post(`/api/projects/${projA}/keyword-map`).set(as(A, orgA)).send({ keyword: "beta", pageUrl: "https://rt.test/beta" })).status).toBe(201);
    expect((await http.post(`/api/projects/${projA}/keyword-map`).set(as(A, orgA)).send({ keyword: "beta", pageUrl: "javascript:1" })).status).toBe(400);
    const m2 = (await http.get(`/api/projects/${projA}/keyword-map`).set(as(A, orgA))).body;
    expect(m2.mapping.find((x: { keyword: string }) => x.keyword === "beta")).toMatchObject({ targetUrl: "https://rt.test/beta", source: "manual" });
    const b = (await http.get(`/api/projects/${projB}/keyword-map`).set(as(B, orgB))).body;
    expect(b.mapping).toHaveLength(0);
    expect(b.manual).toHaveLength(0);
    expect((await http.get(`/api/projects/${projA}/keyword-map`).set(as(B, orgB))).status).toBeGreaterThanOrEqual(403);
    expect((await http.post(`/api/projects/${projA}/keyword-map`).set(as(B, orgB)).send({ keyword: "x", pageUrl: "https://a.test/" })).status).toBeGreaterThanOrEqual(403);
    expect((await http.post(`/api/projects/${projA}/keyword-map/remove`).set(as(A, orgA)).send({ keyword: "beta" })).body.removed).toBe(1);
  });
});
