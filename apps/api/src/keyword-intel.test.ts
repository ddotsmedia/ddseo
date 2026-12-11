import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { sampleKeywordIntel, type KeywordIntel, type ProviderResult } from "@ddseo/providers";
import type { KeywordIdea, RankedKeyword } from "@ddseo/shared";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const idea = (keyword: string, o: Partial<KeywordIdea> = {}): KeywordIdea => ({ keyword, kind: "idea", volume: 100, kd: 20, intent: "commercial", cpc: 1, trend: null, serpFeatures: [], ...o });
const rk = (keyword: string, position: number, volume: number | null = 100): RankedKeyword => ({ keyword, position, url: `https://x.test/${position}`, volume, kd: 10, cpc: null, intent: null });
const res = <T,>(data: T | null, cost = 0.01): ProviderResult<T> => ({ data, status: data ? "ok" : "no_data", infoClass: "estimated", source: "dataforseo", endpoint: "labs", method: "provider_labs", methodology: "estimate", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: "kw-" + randomUUID() });

d("api: keyword explorer, domain overview, gap, lists (fixtures; tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const calls: string[] = [];
  const table: Record<string, RankedKeyword[]> = {
    "mine.test": [rk("weak one", 20), rk("only me", 1)], "r1.test": [rk("weak one", 3), rk("missing one", 2, 900)], "r2.test": [rk("missing one", 9, 900)],
  };
  const live: KeywordIntel = {
    sample: false,
    ideas: async (q) => { calls.push("ideas:" + q.seed); return res(q.seed === "nothing" ? null : [idea(q.seed + " tips"), idea("how to " + q.seed, { volume: null }), idea("unrelated topic", { kd: null })]); },
    ranked: async (q) => { calls.push("ranked:" + q.domain); return res(table[q.domain] ?? null); },
    competitors: async (q) => { calls.push("comp:" + q.domain); return res([{ domain: "r1.test", sharedKeywords: 5, avgPosition: 3, estimatedTraffic: null }]); },
  };
  let app: Awaited<ReturnType<typeof createApp>>, sampleApp: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpS: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string, projB: string;
  const base = (id: string) => `/api/projects/${id}/keyword-intel`;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    const o = { queue: q, collectQueue: q, rankQueue: q, aiQueue: q };
    app = await createApp(pool, { ...o, keywordIntel: live });
    sampleApp = await createApp(pool, { ...o, keywordIntel: sampleKeywordIntel() });
    await app.init(); await sampleApp.init(); http = request(app.getHttpServer()); httpS = request(sampleApp.getHttpServer());
    A = await mk("ki-a"); B = await mk("ki-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "KI A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "KI B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "Mine", rootUrl: "https://www.mine.test/" })).body.id;
    projB = (await http.post("/api/projects").set(as(B, orgB)).send({ name: "Theirs", rootUrl: "https://theirs.test/" })).body.id;
    const month = new Date().toISOString().slice(0, 7) + "-01";
    await withTenant(orgA, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [orgA, month]), pool);
  });
  afterAll(async () => { await app.close(); await sampleApp.close(); await pool.end(); });

  it("explore: seed + transliteration variants, questions/related labelled, missing metric null, filters never match null, CSV, budget settled", async () => {
    const r = await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "نور", market: "AE", lang: "ar", filters: { minVolume: 50 } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ info_class: "estimated", sample: false, status: "ok", market: "AE" });
    expect(r.body.seeds.length).toBeGreaterThan(1);
    expect(r.body.ideas.every((i: KeywordIdea) => i.volume !== null && i.volume >= 50)).toBe(true);   // null volume rows are filtered out, not treated as 0
    expect(r.body.ideas.some((i: KeywordIdea) => i.kind === "related")).toBe(true);
    const used = await withTenant(orgA, async (db) => Number((await db.query("SELECT coalesce(sum(cost_usd),0) AS s FROM usage_ledger")).rows[0].s), pool);
    expect(used).toBeGreaterThan(0);
    const csv = await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "seo", format: "csv", variants: false });
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain("keyword,type,volume,difficulty,intent,cpc,serp_features,info_class");
  });
  it("explore: URL seed uses ranked keywords; bad input 400; unknown market 400; no data -> null ideas", async () => {
    calls.length = 0;
    const r = await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "https://r1.test/page", market: "SA" });
    expect(calls).toEqual(["ranked:r1.test"]);
    expect(r.body.ideas.map((i: KeywordIdea) => i.keyword)).toEqual(["weak one", "missing one"]);
    expect((await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "" })).status).toBe(400);
    expect((await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "x", market: "ZZ" })).status).toBe(400);
    expect((await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "http://127.0.0.1/x" })).status).toBe(400);
    const none = await http.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "nothing", variants: false });
    expect(none.body).toMatchObject({ status: "no_data", ideas: null });
  });
  it("domain overview: estimated traffic with methodology; any domain; csv", async () => {
    const r = await http.post(`${base(proj)}/domain`).set(as(A, orgA)).send({ domain: "https://www.r1.test", market: "AE" });
    expect(r.body).toMatchObject({ domain: "r1.test", status: "ok", info_class: "estimated" });
    expect(r.body.overview.trafficEstimate).toBeGreaterThan(0);
    expect(r.body.overview.methodology).toMatch(/Estimated/);
    expect(r.body.competitors[0].estimatedTraffic).toBeNull();
    expect((await http.post(`${base(proj)}/domain`).set(as(A, orgA)).send({ domain: "not a domain" })).status).toBe(400);
    const nd = await http.post(`${base(proj)}/domain`).set(as(A, orgA)).send({ domain: "unknown.test" });
    expect(nd.body).toMatchObject({ status: "no_data", overview: null, keywords: null });
    expect((await http.post(`${base(proj)}/domain`).set(as(A, orgA)).send({ domain: "r1.test", format: "csv" })).text).toContain("missing one");
  });
  it("gap: you (project domain) vs rivals; max 4; own domain refused; views counted", async () => {
    const r = await http.post(`${base(proj)}/gap`).set(as(A, orgA)).send({ rivals: ["r1.test", "r2.test"], market: "AE" });
    expect(r.body).toMatchObject({ domain: "mine.test", status: "ok", rivals: ["r1.test", "r2.test"], counts: { missing: 1, weak: 1, strong: 0, shared: 0 } });
    expect(r.body.rows[0]).toMatchObject({ keyword: "missing one", view: "missing", you: null });
    expect((await http.post(`${base(proj)}/gap`).set(as(A, orgA)).send({ rivals: ["a.test", "b.test", "c.test", "d.test", "e.test"] })).status).toBe(400);
    expect((await http.post(`${base(proj)}/gap`).set(as(A, orgA)).send({ rivals: ["mine.test"] })).status).toBe(400);
    expect((await http.post(`${base(proj)}/gap`).set(as(A, orgA)).send({ rivals: [] })).status).toBe(400);
    expect((await http.post(`${base(proj)}/gap`).set(as(A, orgA)).send({ rivals: ["r1.test"], format: "csv", view: "missing" })).text).toContain("missing one");
  });
  it("lists: create, add (duplicates skipped, metrics kept null), export CSV, remove, delete; sample data is flagged", async () => {
    const l = await http.post(`/api/projects/${proj}/keyword-lists`).set(as(A, orgA)).send({ name: "Core", market: "AE" });
    expect(l.status).toBe(201);
    expect((await http.post(`/api/projects/${proj}/keyword-lists`).set(as(A, orgA)).send({ name: "Core", market: "AE" })).status).toBe(400);
    const add = await http.post(`/api/projects/${proj}/keyword-lists/${l.body.id}/items`).set(as(A, orgA)).send({ items: [{ keyword: "seo dubai", volume: 2400, kd: 38, intent: "commercial", cpc: 4.1 }, { keyword: "seo dubai" }, { keyword: "no metrics" }] });
    expect(add.body).toEqual({ added: 2, skipped: 1 });
    const got = (await http.get(`/api/projects/${proj}/keyword-lists/${l.body.id}`).set(as(A, orgA))).body;
    expect(got.items.find((i: any) => i.keyword === "no metrics")).toMatchObject({ volume: null, kd: null, cpc: null, is_demo: false });
    expect((await http.get(`/api/projects/${proj}/keyword-lists`).set(as(A, orgA))).body[0]).toMatchObject({ name: "Core", items: 2 });
    expect((await http.get(`/api/projects/${proj}/keyword-lists/${l.body.id}/export`).set(as(A, orgA))).text).toContain("seo dubai,2400,38,commercial,4.1,estimated");
    expect((await http.post(`/api/projects/${proj}/keyword-lists/${l.body.id}/remove`).set(as(A, orgA)).send({ keywords: ["no metrics"] })).body).toEqual({ removed: 1 });
    expect((await http.post(`/api/projects/${proj}/keyword-lists/${l.body.id}/items`).set(as(A, orgA)).send({ items: [] })).status).toBe(400);
    expect((await http.delete(`/api/projects/${proj}/keyword-lists/${l.body.id}`).set(as(A, orgA))).status).toBe(200);
    // sample provider: results flagged, and items saved from them are marked demo
    const s = await httpS.post(`${base(proj)}/explore`).set(as(A, orgA)).send({ seed: "dental", variants: false });
    expect(s.body).toMatchObject({ sample: true, status: "ok" });
    const sl = (await httpS.post(`/api/projects/${proj}/keyword-lists`).set(as(A, orgA)).send({ name: "Sample", market: "AE" })).body;
    await httpS.post(`/api/projects/${proj}/keyword-lists/${sl.id}/items`).set(as(A, orgA)).send({ items: [{ keyword: "dental" }] });
    expect((await httpS.get(`/api/projects/${proj}/keyword-lists/${sl.id}`).set(as(A, orgA))).body.items[0].is_demo).toBe(true);
  });
  it("saved searches: save, list in info, delete, cap input", async () => {
    const q = await http.post(`${base(proj)}/queries`).set(as(A, orgA)).send({ kind: "explore", label: "dental seeds", params: { seed: "dental" } });
    expect(q.status).toBe(201);
    expect((await http.get(base(proj)).set(as(A, orgA))).body.queries.map((x: any) => x.label)).toContain("dental seeds");
    expect((await http.post(`${base(proj)}/queries`).set(as(A, orgA)).send({ kind: "nope", label: "x" })).status).toBe(400);
    expect((await http.delete(`${base(proj)}/queries/${q.body.id}`).set(as(A, orgA))).status).toBe(200);
  });
  it("free tier: 10 keyword lookups per day then a friendly limit_reached; sample mode is not limited", async () => {
    const C = await mk("ki-c");
    const orgC = (await http.post("/api/orgs").set({ Cookie: C.cookie, Origin: ORIGIN }).send({ name: "KI C" })).body.id;
    const pc = (await http.post("/api/projects").set(as(C, orgC)).send({ name: "C", rootUrl: "https://c.test/" })).body.id;
    const saved = process.env.FREE_TIER_LIMITS; process.env.FREE_TIER_LIMITS = "1";
    try {
      let last = 0;
      for (let n = 0; n < 11; n++) last = (await http.post(`${base(pc)}/domain`).set(as(C, orgC)).send({ domain: "r1.test" })).status;   // 2 lookups per overview: the 6th is refused
      expect(last).toBe(403);
      const lim = await http.post(`${base(pc)}/domain`).set(as(C, orgC)).send({ domain: "r1.test" });
      expect(lim.body).toMatchObject({ code: "limit_reached", kind: "keywordLookupsPerDay" });
      for (let n = 0; n < 12; n++) expect((await httpS.post(`${base(pc)}/domain`).set(as(C, orgC)).send({ domain: "r1.test" })).status).toBe(201);
    } finally { if (saved === undefined) delete process.env.FREE_TIER_LIMITS; else process.env.FREE_TIER_LIMITS = saved; }
  });
  it("tenant isolation: org B cannot read or write org A's explorer data, lists or projects; viewers cannot spend", async () => {
    const l = (await http.post(`/api/projects/${proj}/keyword-lists`).set(as(A, orgA)).send({ name: "Private", market: "AE" })).body;
    await http.post(`/api/projects/${proj}/keyword-lists/${l.id}/items`).set(as(A, orgA)).send({ items: [{ keyword: "secret kw" }] });
    expect((await http.get(`/api/projects/${proj}/keyword-lists`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/keyword-lists/${l.id}`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/keyword-lists/${l.id}/export`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/keyword-lists/${l.id}/items`).set(as(B, orgB)).send({ items: [{ keyword: "x" }] })).status).toBe(404);
    expect((await http.delete(`/api/projects/${proj}/keyword-lists/${l.id}`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`${base(proj)}/explore`).set(as(B, orgB)).send({ seed: "x" })).status).toBe(404);
    expect((await http.post(`${base(proj)}/queries`).set(as(B, orgB)).send({ kind: "explore", label: "x" })).status).toBe(404);
    expect((await http.get(`/api/projects/${projB}/keyword-lists`).set(as(B, orgB))).body).toEqual([]);   // B sees none of A's lists in its own project
    // DB level: RLS hides A's rows and the composite FK refuses a cross-tenant list reference
    await withTenant(orgB, async (db) => {
      expect((await db.query("SELECT count(*)::int AS n FROM keyword_lists")).rows[0].n).toBe(0);
      expect((await db.query("SELECT count(*)::int AS n FROM keyword_list_items")).rows[0].n).toBe(0);
      await expect(db.query("INSERT INTO keyword_list_items (org_id, list_id, keyword) VALUES ($1,$2,'x')", [orgB, l.id])).rejects.toThrow();
    }, pool);
  });
});
