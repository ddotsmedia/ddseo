import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { createApp } from "./app.js";
import { RateLimiter } from "./ratelimit.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

d("api: public tools (free audit, free AI check, licence request)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, site: Awaited<ReturnType<typeof startFixtureSite>>;
  const sent: { to: string; kind: string; body: string }[] = [];
  let humans = true;
  const limiter = new RateLimiter();
  const noQ = { async enqueue() {} };
  beforeAll(async () => {
    site = await startFixtureSite();
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: {
      guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, limiter,
      send: async (m) => { sent.push(m); return true; }, turnstile: async () => humans,
      sampleAnswers: async (brand) => [{ prompt: `best ${brand}`, mentioned: true, cited: false }],
    } });
    await app.init(); http = request(app.getHttpServer());
  });
  afterAll(async () => { await site.close(); await app.close(); await pool.end(); });

  it("free audit: async job, 50-page cap, severity summary, CTA, no login needed", async () => {
    limiter.reset();
    const r = await http.post("/api/public/audit").send({ url: site.origin });
    expect(r.status).toBe(202);
    let res: { status: string; result?: Record<string, unknown> } = { status: "running" };
    for (let i = 0; i < 100 && res.status === "running"; i++) { await new Promise((x) => setTimeout(x, 100)); res = (await http.get(`/api/public/audit/${r.body.id}`)).body; }
    expect(res.status).toBe("done");
    const out = res.result as { pagesCrawled: number; limit: number; totalFindings: number; topFindings: { severity: string }[]; aiBots: unknown[]; cta: { text: string } };
    expect(out.pagesCrawled).toBeGreaterThan(5); expect(out.pagesCrawled).toBeLessThanOrEqual(50); expect(out.limit).toBe(50);
    expect(out.totalFindings).toBeGreaterThan(0); expect(out.topFindings.length).toBeLessThanOrEqual(10);
    expect(out.aiBots.length).toBe(7); expect(out.cta.text).toBe("Request a free licence key");
    expect((await http.get("/api/public/audit/deadbeef")).status).toBe(404);
  });

  it("free audit and AI check refuse private/unsafe targets and bad input (SSRF guard stays on)", async () => {
    limiter.reset();
    const strict = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { limiter: new RateLimiter(), perHostIntervalMs: 0 } });
    await strict.init();
    const h = request(strict.getHttpServer());
    const a = await h.post("/api/public/audit").send({ url: "http://127.0.0.1:9/" });
    expect(a.status).toBe(202);
    let st = "running"; let body: { error?: string } = {};
    for (let i = 0; i < 50 && st === "running"; i++) { await new Promise((x) => setTimeout(x, 100)); body = (await h.get(`/api/public/audit/${a.body.id}`)).body; st = body.status as never; }
    expect(st).toBe("failed"); expect(body.error).toMatch(/could not reach/i);
    expect((await h.post("/api/public/ai-check").send({ url: "http://169.254.169.254/" })).status).toBe(400);
    expect((await h.post("/api/public/ai-check").send({ url: "" })).status).toBe(400);
    await strict.close();
  });

  it("per-IP limits: 3 audits and 10 AI checks per day, then 429 with retry info", async () => {
    limiter.reset();
    for (let i = 0; i < 3; i++) expect([202, 503]).toContain((await http.post("/api/public/audit").send({ url: site.origin })).status);   // 503 = busy (2 concurrent jobs)
    const blocked = await http.post("/api/public/audit").send({ url: site.origin });
    expect(blocked.status).toBe(429); expect(blocked.body).toMatchObject({ code: "rate_limited" }); expect(blocked.body.retryAfterSec).toBeGreaterThan(0);
    limiter.reset();
    for (let i = 0; i < 10; i++) expect((await http.post("/api/public/ai-check").send({ url: site.origin })).status).toBe(200);
    expect((await http.post("/api/public/ai-check").send({ url: site.origin })).status).toBe(429);
  });

  it("free AI check: bots, llms.txt, JSON-LD, sitemap; sampling runs only with a brand and a provider; no composite score", async () => {
    limiter.reset();
    const r = await http.post("/api/public/ai-check").send({ url: site.origin, brand: "Acme" });
    expect(r.status).toBe(200);
    expect(r.body.aiBots).toHaveLength(7);
    expect(r.body.aiBots.every((b: { status: string }) => ["allowed", "blocked", "unknown"].includes(b.status))).toBe(true);
    expect(r.body.llmsTxt).toBe("absent"); expect(r.body.sitemapDeclared).toBe(true);
    expect(r.body.answerSampling).toMatchObject({ status: "ok" });
    expect(r.body.cta.text).toBe("Request a free licence key");
    expect(Object.keys(r.body)).not.toContain("score");
    const nob = await http.post("/api/public/ai-check").send({ url: site.origin });
    expect(nob.body.answerSampling).toMatchObject({ status: "not_run", reason: "needs_provider" });
  });

  it("licence request: Turnstile, verified email, one licence per email and per company domain, key shown once", async () => {
    limiter.reset(); sent.length = 0;
    const u = randomUUID().slice(0, 8), dom = `corp-${u}.example`;
    humans = false;
    expect((await http.post("/api/public/licence-request").send({ email: `a@${dom}` })).status).toBe(400);
    humans = true;
    expect((await http.post("/api/public/licence-request").send({ email: "not-an-email" })).status).toBe(400);
    const r = await http.post("/api/public/licence-request").send({ email: `A+x@${dom}`, company: "Corp" });
    expect(r.status).toBe(201); expect(r.body.status).toBe("verification_sent");
    const token = /token=([0-9a-f]{48})/.exec(sent[0]!.body)![1]!;
    expect((await http.post("/api/public/licence-request/verify").send({ token: "0".repeat(48) })).status).toBe(400);
    const v = await http.post("/api/public/licence-request/verify").send({ token });
    expect(v.status).toBe(200); expect(v.body.key).toMatch(/^DDSEO-/); expect(v.body.days).toBe(90);
    expect(sent.some((m) => m.kind === "licence" && m.body.includes(v.body.key))).toBe(true);
    expect((await http.post("/api/public/licence-request/verify").send({ token })).status).toBe(400);          // single use
    expect((await pool.query("SELECT bound_email, status FROM licences WHERE key_hash <> $1 AND batch = 'public-signup' AND bound_email = $2", ["x", `a+x@${dom}`])).rows[0]).toMatchObject({ status: "unused" });
    expect((await http.post("/api/public/licence-request").send({ email: `a@${dom}` })).status).toBe(409);       // same email, +tag stripped
    expect((await http.post("/api/public/licence-request").send({ email: `b@${dom}` })).status).toBe(409);       // same company domain
    limiter.reset();
    const g = `g${u}@gmail.com`;                                                                                  // free mail: company rule does not apply
    expect((await http.post("/api/public/licence-request").send({ email: g })).status).toBe(201);
    const t2 = /token=([0-9a-f]{48})/.exec(sent.at(-1)!.body)![1]!;
    expect((await http.post("/api/public/licence-request/verify").send({ token: t2 })).status).toBe(200);
    expect((await http.post("/api/public/licence-request").send({ email: `h${u}@gmail.com` })).status).toBe(201);
    expect((await pool.query("SELECT count(*)::int n FROM licence_requests WHERE token_hash = $1", [token])).rows[0].n).toBe(0);   // only the hash is stored
  });

  it("without a mail provider the outbox keeps the message and dev returns the link only outside production", async () => {
    limiter.reset();
    const app2 = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { limiter: new RateLimiter(), turnstile: async () => true } });
    await app2.init();
    const saved = process.env.RESEND_API_KEY; delete process.env.RESEND_API_KEY;
    const email = `n${randomUUID().slice(0, 8)}@gmail.com`;
    const r = await request(app2.getHttpServer()).post("/api/public/licence-request").send({ email });
    expect(r.body.devVerifyUrl).toMatch(/\/en\/request-licence\/verify\?token=/);
    expect((await pool.query("SELECT status FROM email_outbox WHERE to_email = $1", [email])).rows[0].status).toBe("no_provider");
    process.env.RESEND_API_KEY = saved; if (saved === undefined) delete process.env.RESEND_API_KEY;
    await app2.close();
  });
});
