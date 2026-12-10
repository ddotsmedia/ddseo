import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010", H = "https://chg.test";

d("api: change requests, validation, scheduling and tenant isolation (flow evidence lives in acceptance gate 8)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let live = "Old title";
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  const body = (o: object = {}) => ({ kind: "title_meta", field: "title", targetUrl: `${H}/p`, value: "New title", channel: "wordpress_plugin", ...o });
  const propose = (o: object = {}) => http.post(`/api/projects/${proj}/changes`).set(as(A, orgA)).send(body(o));

  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, profile: { fetchHtml: async () => `<html><head><title>${live}</title></head></html>` } });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("ch-a"); B = await mk("ch-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Chg A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Chg B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "c", rootUrl: `${H}/` })).body.id;
    await withTenant(orgA, async (db) => {
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',5,1,'completed',now()) RETURNING id", [orgA, proj])).rows[0].id;
      await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, title, meta_description, fetched_at) VALUES ($1,$2,$3,0,'ok','text/html','Old title',NULL,now())", [orgA, run, `${H}/p`]);
      await db.query("INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,$3,(SELECT id FROM users LIMIT 1))", [orgA, proj, JSON.stringify({ name: "Chg Co", url: H, services: ["x"], locations: [], sameAs: [] })]);
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("validates what can be proposed: own site only, length limits, valid JSON-LD, real links, a crawled base page", async () => {
    expect((await propose({ kind: "nope" })).body.message).toMatch(/Choose what to change/);
    expect((await propose({ channel: "ftp" })).body.message).toMatch(/Choose how/);
    expect((await propose({ targetUrl: "https://other.test/p" })).body.message).toMatch(/your own site/);
    expect((await propose({ value: "x".repeat(80) })).body.message).toMatch(/1 to 70/);
    expect((await propose({ targetUrl: `${H}/uncrawled` })).body.message).toMatch(/not found in your last crawl/);
    expect((await propose({ kind: "template_schema", field: "jsonld", value: "{bad" })).body.message).toMatch(/valid JSON-LD/);
    expect((await propose({ kind: "internal_link", field: "internal_link", value: { href: "https://evil.test/x", anchor: "a" } })).body.message).toMatch(/same site/);
    const ld = await propose({ kind: "template_schema", field: "jsonld", value: { "@context": "https://schema.org", "@type": "Organization", name: "X" } });
    expect(ld.status).toBe(201); expect(ld.body.preview).toMatchObject({ isAddition: true });
    const bf = await propose({ kind: "brand_facts", field: "jsonld", value: undefined });
    expect(bf.status).toBe(201); expect(bf.body.preview.lines[0].text).toContain("Chg Co");     // built from the saved brand facts
    const link = await propose({ kind: "internal_link", field: "internal_link", value: { href: "/related", anchor: "Related" } });
    expect(link.status).toBe(201);
  });

  it("scheduling, pausing and resuming follow the state machine; a scheduled change is not delivered before its time", async () => {
    const r = await propose({ value: "Scheduled title" });
    const tok = (await http.post(`/api/projects/${proj}/delivery-tokens`).set(as(A, orgA)).send({ channel: "wordpress_plugin" })).body.token as string;
    expect((await http.post(`/api/changes/${r.body.id}/schedule`).set(as(A, orgA)).send({ at: new Date(Date.now() + 3600_000).toISOString() })).status).toBe(409);   // not approved yet
    await http.post(`/api/changes/${r.body.id}/approve`).set(as(A, orgA)).send({});
    expect((await http.post(`/api/changes/${r.body.id}/schedule`).set(as(A, orgA)).send({ at: "2020-01-01" })).status).toBe(400);
    const at = new Date(Date.now() + 3600_000).toISOString();
    expect((await http.post(`/api/changes/${r.body.id}/schedule`).set(as(A, orgA)).send({ at })).body.status).toBe("scheduled");
    expect((await http.get("/api/delivery/manifest").set("Authorization", `Bearer ${tok}`)).body.changes.map((c: { id: string }) => c.id)).not.toContain(r.body.id);
    expect((await http.post(`/api/changes/${r.body.id}/pause`).set(as(A, orgA)).send({})).body.status).toBe("paused");
    expect((await http.post(`/api/changes/${r.body.id}/resume`).set(as(A, orgA)).send({})).body.status).toBe("scheduled");
    await withTenant(orgA, (db) => db.query("UPDATE change_requests SET scheduled_for = now() - interval '1 minute' WHERE id = $1", [r.body.id]), pool);
    expect((await http.get("/api/delivery/manifest").set("Authorization", `Bearer ${tok}`)).body.changes.map((c: { id: string }) => c.id)).toContain(r.body.id);   // due now
    expect((await http.get("/api/delivery/manifest").set("Authorization", `Bearer ${tok}`)).body.changes[0]).toHaveProperty("expectCurrentHash");
  });

  it("an agent token only sees its own channel; tenants cannot see or act on each other's changes or tokens", async () => {
    const r = await propose({ value: "Channel title", channel: "cloudflare_worker" });
    await http.post(`/api/changes/${r.body.id}/approve`).set(as(A, orgA)).send({});
    const wp = (await http.post(`/api/projects/${proj}/delivery-tokens`).set(as(A, orgA)).send({ channel: "wordpress_plugin" })).body.token as string;
    expect((await http.get("/api/delivery/manifest").set("Authorization", `Bearer ${wp}`)).body.changes.map((c: { id: string }) => c.id)).not.toContain(r.body.id);
    expect((await http.get(`/api/projects/${proj}/changes`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/changes/${r.body.id}/approve`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await http.post(`/api/changes/${r.body.id}/rollback`).set(as(B, orgB)).send({})).status).toBe(404);
    expect((await http.post(`/api/projects/${proj}/delivery-tokens`).set(as(B, orgB)).send({ channel: "api" })).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/delivery-tokens`).set(as(A, orgA))).body[0]).not.toHaveProperty("token_hash");
    expect((await withTenant(orgB, (db) => db.query("SELECT count(*)::int n FROM change_requests"), pool)).rows[0].n).toBe(0);
    expect((await http.post("/api/delivery/ack").set("Authorization", `Bearer ${wp}`).send({ changeId: r.body.id, result: "applied" })).status).toBe(400);   // a different channel's change is not this agent's
  });
});
