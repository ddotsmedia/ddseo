import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { createApp } from "./app.js";
import { RateLimiter } from "./ratelimit.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

d("api: public site tools, contact, newsletter, status (§2V)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof createApp>>, http: ReturnType<typeof request>, site: Awaited<ReturnType<typeof startFixtureSite>>;
  const sent: { to: string; kind: string; body: string }[] = [];
  const limiter = new RateLimiter();
  const noQ = { async enqueue() {} };
  beforeAll(async () => {
    site = await startFixtureSite();
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: {
      guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, limiter, send: async (m) => { sent.push(m); return true; }, turnstile: async () => true,
      psi: async () => null, webCheck: async () => true,
    } });
    await app.init(); http = request(app.getHttpServer());
  });
  afterAll(async () => { await site.close(); await app.close(); await pool.end(); });

  it("tools: robots, schema (url + pasted), hreflang, meta, llms.txt and speed estimate answer on a public fixture page", async () => {
    limiter.reset();
    const robots = await http.post("/api/public/tools/robots").send({ url: site.origin });
    expect(robots.status).toBe(200); expect(robots.body.bots.length).toBe(7);
    const sch = await http.post("/api/public/tools/schema").send({ url: site.origin });
    expect(sch.status).toBe(200); expect(Array.isArray(sch.body.blocks)).toBe(true);
    const pasted = await http.post("/api/public/tools/schema").send({ jsonld: JSON.stringify({ "@context": "https://schema.org", "@type": "Organization" }) });
    expect(pasted.body.errors).toBe(1); expect(pasted.body.source).toBe("pasted");
    const hl = await http.post("/api/public/tools/hreflang").send({ url: site.origin });
    expect(hl.status).toBe(200); expect(hl.body.issues.length).toBeGreaterThan(0);
    const meta = await http.post("/api/public/tools/meta").send({ url: site.origin });
    expect(meta.status).toBe(200); expect(typeof meta.body.meta.title).toBe("string");
    const llms = await http.post("/api/public/tools/llms-txt").send({ url: site.origin });
    expect(llms.status).toBe(200); expect(["present", "absent", "unknown"]).toContain(llms.body.presence); expect(llms.body.note).toMatch(/no search engine/i);
    const sp = await http.post("/api/public/tools/speed").send({ url: site.origin });
    expect(sp.status).toBe(200); expect(sp.body).toMatchObject({ method: "estimate", infoClass: "estimated", psi: null });
  });

  it("tools refuse private targets with the SSRF guard on, bad input, and rate-limit", async () => {
    const strict = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { limiter: new RateLimiter(), perHostIntervalMs: 0, psi: async () => null } });
    await strict.init();
    const h = request(strict.getHttpServer());
    expect((await h.post("/api/public/tools/meta").send({ url: "http://127.0.0.1:9/" })).status).toBe(400);
    expect((await h.post("/api/public/tools/hreflang").send({ url: "" })).status).toBe(400);
    await strict.close();
    const lim = new RateLimiter();
    const a = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, publicDeps: { guard: { allowLoopbackForTesting: true }, limiter: lim, psi: async () => null } });
    await a.init();
    const hh = request(a.getHttpServer());
    let last = 200; for (let i = 0; i < 11; i++) last = (await hh.post("/api/public/tools/speed").send({ url: site.origin })).status;
    expect(last).toBe(429); await a.close();
  });

  it("contact: validated, stored, mailed to the owner mailbox; bad input refused", async () => {
    limiter.reset(); sent.length = 0;
    expect((await http.post("/api/public/contact").send({ name: "A", email: "bad", message: "hello there friend" })).status).toBe(400);
    expect((await http.post("/api/public/contact").send({ name: "A", email: "a@x.com", message: "short" })).status).toBe(400);
    const r = await http.post("/api/public/contact").send({ name: "Amal", email: `a${randomUUID().slice(0, 6)}@x.com`, message: "Hello, I have a question about Arabic tracking." });
    expect(r.status).toBe(201);
    expect(sent.some((m) => m.kind === "contact" && m.to === "admin@ddotsseo.com" && /Arabic tracking/.test(m.body))).toBe(true);
    expect((await pool.query("SELECT count(*)::int AS n FROM contact_messages WHERE name = 'Amal'")).rows[0].n).toBeGreaterThan(0);
  });

  it("newsletter: double opt-in, same answer for known addresses, confirm and unsubscribe by token", async () => {
    limiter.reset(); sent.length = 0;
    const email = `n${randomUUID().slice(0, 8)}@x.com`;
    const s = await http.post("/api/public/newsletter").send({ email, locale: "ar" });
    expect(s.body.status).toBe("confirmation_sent");
    const mail = sent.find((m) => m.kind === "newsletter" && m.to === email)!; const token = /token=([0-9a-f]{48})/.exec(mail.body)![1]!;
    expect((await pool.query("SELECT confirmed_at FROM newsletter_subscribers WHERE email_norm = $1", [email])).rows[0].confirmed_at).toBeNull();
    expect((await http.post("/api/public/newsletter/confirm").send({ token: "0".repeat(48) })).status).toBe(404);
    expect((await http.post("/api/public/newsletter/confirm").send({ token })).body.status).toBe("subscribed");
    expect((await pool.query("SELECT confirmed_at FROM newsletter_subscribers WHERE email_norm = $1", [email])).rows[0].confirmed_at).not.toBeNull();
    sent.length = 0;
    const again = await http.post("/api/public/newsletter").send({ email });
    expect(again.body.status).toBe("confirmation_sent"); expect(sent.length).toBe(0);
    expect((await http.post("/api/public/newsletter/unsubscribe").send({ token })).body.status).toBe("unsubscribed");
    expect((await http.post("/api/public/newsletter").send({ email: "nope" })).status).toBe(400);
  });

  it("status: records a sample and reports honest uptime (no percentage before 20 samples)", async () => {
    limiter.reset();
    const r = await http.get("/api/public/status");
    expect(r.status).toBe(200); expect(r.body.api).toBe(true); expect(r.body.web).toBe(true); expect(r.body.samples30d).toBeGreaterThan(0);
    if (r.body.samples30d < 20) expect(r.body.uptime30d).toBeNull();
  });
});
