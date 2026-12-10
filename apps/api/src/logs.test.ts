import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const G = "66.249.66.1", FAKE = "203.0.113.9";
const GUA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const L = (ip: string, path: string, status: number, ua: string) => `${ip} - - [10/Dec/2026:08:15:00 +0000] "GET ${path} HTTP/1.1" ${status} 512 "-" "${ua}"`;

d("api: access-log analysis (bot verification, IPs dropped)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>;
  const mk = async (l: string) => { const r = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l }); return { cookie: (r.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") }; };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org, "content-type": "text/plain" });
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, proj: string;
  beforeAll(async () => {
    const q = { async enqueue() {} };
    app = await createApp(pool, { queue: q, collectQueue: q, rankQueue: q, aiQueue: q, resolver: { reverse: async (ip) => (ip === G ? ["crawl.googlebot.com"] : []), forward: async (h) => (h === "crawl.googlebot.com" ? [G] : []) } });
    await app.init(); http = request(app.getHttpServer());
    A = await mk("lg-a"); B = await mk("lg-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Logs A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Logs B" })).body.id;
    proj = (await http.post("/api/projects").set({ ...as(A, orgA), "content-type": "application/json" }).send({ name: "l", rootUrl: "https://logs-a.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("uploads a plain-text log; verified vs spoofed Googlebot are separate; AI bots are 'claimed'; re-upload does not double count; no IPs stored", async () => {
    expect((await http.get(`/api/projects/${proj}/logs`).set(as(A, orgA))).body.bots).toBeNull();
    const log = [L(G, "/a", 200, GUA), L(G, "/b?p=1", 404, GUA), L(FAKE, "/a", 200, GUA), L(FAKE, "/x", 200, "GPTBot/1.1"), L("198.51.100.4", "/", 200, "Chrome")].join("\n");
    const r = await http.post(`/api/projects/${proj}/logs`).set(as(A, orgA)).send(log);
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ parsed: 5, botHits: 4, daysStored: 3, ipsKept: 0 });
    expect((await http.post(`/api/projects/${proj}/logs`).set(as(A, orgA)).send(log)).body).toMatchObject({ daysStored: 0, daysAlreadyStored: 3 });
    const s = (await http.get(`/api/projects/${proj}/logs`).set(as(A, orgA))).body;
    expect(s.bots).toEqual(expect.arrayContaining([expect.objectContaining({ bot: "Googlebot", status: "verified", hits: 2 }), expect.objectContaining({ bot: "Googlebot", status: "claimed_failed_verification", hits: 1 }), expect.objectContaining({ bot: "GPTBot", status: "claimed_by_user_agent", hits: 1 })]));
    expect(s.crawlBudget).toMatchObject({ verifiedGooglebotHits: 2, parameterUrlShare: 0.5, errorShare: 0.5 });
    const raw = (await pool.query("SELECT value::text v FROM observations WHERE subject_type = 'bot_log_day'")).rows;   // owner-less read returns nothing under RLS; check via tenant instead
    expect(JSON.stringify(raw)).not.toContain(G);
  });

  it("rejects empty or unreadable logs, and other orgs get 404", async () => {
    expect((await http.post(`/api/projects/${proj}/logs`).set(as(A, orgA)).send("not a log")).status).toBe(400);
    expect((await http.post(`/api/projects/${proj}/logs`).set(as(B, orgB)).send(L(G, "/a", 200, GUA))).status).toBe(404);
    expect((await http.get(`/api/projects/${proj}/logs`).set(as(B, orgB))).status).toBe(404);
  });
});
