import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const fx = (n: string) => readFileSync(new URL(`../../../packages/providers/fixtures/${n}.json`, import.meta.url), "utf8");

d("api: entity check (Wikidata / Knowledge Graph, recorded fixtures)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const asked: string[] = [];
  const entityFetch = (async (u: string) => { asked.push(String(u)); return new Response(String(u).includes("wikidata") ? fx("wikidata") : fx("kg"), { status: 200 }); }) as unknown as typeof fetch;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  beforeAll(async () => {
    const noQ = { async enqueue() {} };
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { entityFetch } }); await app.init(); http = request(app.getHttpServer());
    [A, B] = [await mk("a"), await mk("b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "A" })).body.id; orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "B" })).body.id;
    proj = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "p", rootUrl: "https://ddots.ae/" })).body.id;
  });
  afterAll(async () => { delete process.env.KG_API_KEY; await app.close(); await pool.end(); });

  it("needs saved brand facts; then reports Wikidata presence and says the Knowledge Graph is not configured without a key", async () => {
    expect((await http.get(`/api/projects/${proj}/entity-check`).set(as(A, orgA))).status).toBe(404);
    await http.put(`/api/projects/${proj}/brand-facts`).set(as(A, orgA)).send({ name: "Ddotsmedia", url: "https://ddots.ae", services: [], locations: [], sameAs: [] });
    const r = await http.get(`/api/projects/${proj}/entity-check`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body.wikidata).toMatchObject({ status: "ok", exact: true });
    expect(r.body.wikidata.matches[0]).toMatchObject({ id: "Q123456", exactName: true });
    expect(r.body.knowledgeGraph).toEqual({ status: "not_configured", matches: [], exact: false });
    expect(r.body.checklist.join(" ")).toMatch(/never by DDSEO/);
    expect(asked.every((u) => !/ddots|@|api[_-]?key/i.test(decodeURIComponent(u).replace(/Ddotsmedia/g, "")))).toBe(true);   // only the brand name is sent
  });

  it("with a key the Knowledge Graph result is matched on name and website; one check per minute per organisation", async () => {
    process.env.KG_API_KEY = "test-key";
    const orgC = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "C" })).body.id;
    const p2 = (await http.post("/api/projects").set(as(A, orgC)).send({ name: "p", rootUrl: "https://ddots.ae/" })).body.id;
    await http.put(`/api/projects/${p2}/brand-facts`).set(as(A, orgC)).send({ name: "Ddotsmedia", url: "https://ddots.ae", services: [], locations: [], sameAs: [] });
    const r = await http.get(`/api/projects/${p2}/entity-check`).set(as(A, orgC));
    expect(r.body.knowledgeGraph).toMatchObject({ status: "ok", exact: true });
    expect(r.body.knowledgeGraph.matches[0]).toMatchObject({ exactName: true, sameSite: true });
    const again = await http.get(`/api/projects/${p2}/entity-check`).set(as(A, orgC));
    expect(again.status).toBe(429); expect(again.body.message).not.toMatch(/429/);
    delete process.env.KG_API_KEY;
  });

  it("another tenant cannot run it against this project", async () => {
    expect((await http.get(`/api/projects/${proj}/entity-check`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/entity-check`).set(as(B, orgA))).status).toBe(403);
  });
});
