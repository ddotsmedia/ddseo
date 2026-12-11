import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: AI search (C7a routine, crawler split, brand clarity, Search Console checks)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const noQ = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  let A: { cookie: string; id: string }, B: { cookie: string; id: string };
  let orgA: string, orgB: string, projA: string, projB: string;
  const mk = async (l: string) => {
    const email = `${l}-${randomUUID()}@c7a-test.com`;
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: { cookie: string }, name: string) => (await h.post("/api/orgs").set(as(u)).send({ name })).body.id as string;
  const mkProject = async (u: { cookie: string }, org: string, root: string) => (await h.post("/api/projects").set(as(u, org)).send({ name: root, rootUrl: `https://${root}/` })).body.id as string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ } as never);
    await app.init(); h = request(app.getHttpServer());
    A = await mk("c7a-a"); B = await mk("c7a-b");
    orgA = await mkOrg(A, "C7a A"); orgB = await mkOrg(B, "C7a B");
    projA = await mkProject(A, orgA, "a-c7a.test"); projB = await mkProject(B, orgB, "b-c7a.test");
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("routine: a fresh project has no automatic ticks (missing is not done)", async () => {
    const res = await h.get(`/api/projects/${projA}/ai-routine`).set(as(A, orgA));
    expect(res.status).toBe(200);
    expect(res.body.items.every((i: { state: string }) => i.state === "open")).toBe(true);
  });

  it("automatic items cannot be ticked by hand; manual items can", async () => {
    expect((await h.put(`/api/projects/${projA}/ai-routine/ticks/w_prompts`).set(as(A, orgA)).send({ ticked: true })).status).toBe(400);
    const ok = await h.put(`/api/projects/${projA}/ai-routine/ticks/m_gsc`).set(as(A, orgA)).send({ ticked: true });
    expect(ok.status).toBe(200);
    expect(ok.body.state).toBe("marked");
  });

  it("Search Console check: dated entry with a valid status; future date refused", async () => {
    const bad = await h.post(`/api/projects/${projA}/search-console/checks`).set(as(A, orgA)).send({ kind: "manual_action", status: "none", checkedOn: "2999-01-01" });
    expect(bad.status).toBe(400);
    const ok = await h.post(`/api/projects/${projA}/search-console/checks`).set(as(A, orgA)).send({ kind: "manual_action", status: "none", checkedOn: "2026-12-01", note: "No action in GSC" });
    expect(ok.status).toBe(201);
    expect(ok.body.checkedOn).toBe("2026-12-01");
  });

  it("cross-tenant: org B cannot read, tick or add checks on org A's project", async () => {
    expect((await h.get(`/api/projects/${projA}/ai-routine`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/ai/crawlers`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/ai/brand-clarity`).set(as(B, orgB))).status).toBe(404);
    expect((await h.put(`/api/projects/${projA}/ai-routine/ticks/m_gsc`).set(as(B, orgB)).send({ ticked: true })).status).toBe(404);
    expect((await h.post(`/api/projects/${projA}/search-console/checks`).set(as(B, orgB)).send({ kind: "manual_action", status: "none", checkedOn: "2026-12-01" })).status).toBe(404);
    const rows = await withTenant(orgB, (db) => db.query("SELECT 1 FROM search_console_checks WHERE project_id = $1", [projA]), pool);
    expect(rows.rows).toHaveLength(0);
  });

  it("crawler and clarity endpoints answer with no data (not zero) for a new project", async () => {
    const c = await h.get(`/api/projects/${projB}/ai/crawlers`).set(as(B, orgB));
    expect(c.body.search.verdict).toBe("no_data");
    const b = await h.get(`/api/projects/${projB}/ai/brand-clarity`).set(as(B, orgB));
    expect(b.body.hasFacts).toBe(false);
    expect(b.body.models).toEqual([]);
  });

  it("concept gaps: no data and no corrections for a new project; org B cannot read them", async () => {
    const r = await h.get(`/api/projects/${projA}/ai/concept-gaps`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body.infoClass).toBe("generated");
    expect(r.body.hasFacts).toBe(false);
    expect(r.body.concepts).toEqual([]);
    expect(r.body.corrections).toEqual([]);
    expect((await h.get(`/api/projects/${projA}/ai/concept-gaps`).set(as(B, orgB))).status).toBe(404);
  });
});
