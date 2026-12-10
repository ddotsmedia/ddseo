import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import type { BacklinkProfile, ProviderResult } from "@ddseo/providers";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const dom = (domain: string, o: object = {}) => ({ domain, backlinks: 4, rank: 30, dofollow: 4, nofollow: 0, ugc: 0, sponsored: 0, firstSeen: null, lastSeen: null, ...o });
const link = (from: string, anchor: string | null) => ({ domainFrom: from, urlFrom: `https://${from}/p`, anchor, rel: [] as string[] });

d("api: backlinks (provider fixtures; estimated class)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const calls: string[] = [];
  let profiles: Record<string, BacklinkProfile | null> = {};
  let ageDays = 3;                                   // first snapshots are 3 days old so a second refresh is allowed (observations are append-only)
  let app: Awaited<ReturnType<typeof createApp>>, off: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, httpOff: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;

  beforeAll(async () => {
    const q = { async enqueue() {} };
    const base = { queue: q, collectQueue: q, rankQueue: q, aiQueue: q };
    app = await createApp(pool, { ...base, backlinks: async (domain) => { calls.push(domain); const data = profiles[domain] ?? null; return { data, status: data ? "ok" : "no_data", infoClass: "estimated", source: "dataforseo", endpoint: "backlinks", method: "provider_labs", methodology: "provider index, incomplete", observedAt: new Date(Date.now() - ageDays * 86_400_000 + calls.length), costUnits: 2, costUsd: 0.02, chargeRef: "bl-" + randomUUID() } as ProviderResult<BacklinkProfile>; } });
    off = await createApp(pool, { ...base, backlinks: null });
    await app.init(); await off.init(); http = request(app.getHttpServer()); httpOff = request(off.getHttpServer());
    A = await mk("bl-a"); B = await mk("bl-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Links A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Links B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "Acme", rootUrl: "https://www.acme-links.test/" })).body.id;
    await withTenant(orgA, async (db) => { for (const c of ["rival-one.test", "rival-two.test"]) await db.query("INSERT INTO competitors (org_id, project_id, domain) VALUES ($1,$2,$3)", [orgA, proj, c]); await db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [orgA, new Date().toISOString().slice(0, 7) + "-01"]); }, pool);
  });
  afterAll(async () => { await app.close(); await off.close(); await pool.end(); });

  it("503 without credentials; nothing stored before the first refresh (null, not zeros)", async () => {
    expect((await httpOff.post(`/api/projects/${proj}/backlinks/refresh`).set(as(A, orgA))).status).toBe(503);
    const g = (await http.get(`/api/projects/${proj}/backlinks`).set(as(A, orgA))).body;
    expect(g).toMatchObject({ info_class: "estimated", snapshot: null });
  });

  it("refresh stores own + competitor snapshots (budgeted); analysis shows kinds, anchors, gap and a daily refresh limit; tenant isolation", async () => {
    profiles = {
      "acme-links.test": { domains: [dom("news.com"), dom("github.com"), dom("blog.test", { dofollow: 0, nofollow: 4 })], links: [link("news.com", "Acme"), link("blog.test", "click here")] },
      "rival-one.test": { domains: [dom("news.com"), dom("mag.test"), dom("press.test")], links: [] },
      "rival-two.test": { domains: [dom("mag.test"), dom("press.test"), dom("wire.test")], links: [] },
    };
    const r = await http.post(`/api/projects/${proj}/backlinks/refresh`).set(as(A, orgA));
    expect(r.status).toBe(201);
    expect(r.body.targets.map((x: { target: string; status: string }) => x.status)).toEqual(["ok", "ok", "ok"]);
    expect(calls).toEqual(["acme-links.test", "rival-one.test", "rival-two.test"]);
    const g = (await http.get(`/api/projects/${proj}/backlinks`).set(as(A, orgA))).body;
    expect(g.summary).toMatchObject({ referringDomains: 3, byKind: { editorial: 1, profile_or_platform: 1, nofollow_only: 1 } });
    expect(g.anchors.counts).toMatchObject({ branded: 1, generic: 1 });
    expect(g.changes).toBeNull();                                              // first snapshot: nothing to compare with
    expect(g.gap.domains.map((x: { domain: string }) => x.domain)).toEqual(["mag.test", "press.test"]);   // both rivals link, we do not
    expect(g.topDomains[0]).toMatchObject({ domain: "news.com", kind: "editorial" });
    const ob = (await withTenant(orgA, (db) => db.query("SELECT info_class, methodology FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot'", [proj]), pool)).rows;
    expect(ob).toHaveLength(3); expect(ob.every((o) => o.info_class === "estimated" && o.methodology)).toBe(true);
    expect((await withTenant(orgA, (db) => db.query("SELECT count(*)::int n FROM usage_ledger WHERE unit = 'backlinks'"), pool)).rows[0].n).toBe(3);
    const again = await http.post(`/api/projects/${proj}/backlinks/refresh`).set(as(A, orgA));
    expect(again.status).toBe(201);                                            // 3-day-old snapshot: refresh allowed
    expect((await http.get(`/api/projects/${proj}/backlinks`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/backlinks/refresh`).set(as(B, orgB))).status).toBe(404);
  });

  it("a second snapshot reports new and lost domains", async () => {
    ageDays = 0;
    profiles["acme-links.test"] = { domains: [dom("news.com"), dom("github.com"), dom("newsite.test")], links: [] };
    expect((await http.post(`/api/projects/${proj}/backlinks/refresh`).set(as(A, orgA))).status).toBe(201);
    const g = (await http.get(`/api/projects/${proj}/backlinks`).set(as(A, orgA))).body;
    expect(g.changes).toEqual({ new: ["newsite.test"], lost: ["blog.test"] });
    const tooSoon = await http.post(`/api/projects/${proj}/backlinks/refresh`).set(as(A, orgA));
    expect(tooSoon.status).toBe(400); expect(tooSoon.body.message).toMatch(/tomorrow/);          // one refresh a day
  });
});
