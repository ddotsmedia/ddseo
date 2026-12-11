import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { CollectQueue, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

/** Regression for the Overview "API unavailable" banner: every call the Overview page makes must answer 200, quickly, for projects in odd crawl states. */
d("api: overview endpoints for projects in odd crawl states", () => {
  const pool = new pg.Pool({ connectionString: url });
  const queue: CrawlQueue = { async enqueue() {} };
  const collectQueue: CollectQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  let cookie: string, orgId: string;
  const hdr = () => ({ Cookie: cookie, Origin: ORIGIN, "x-org-id": orgId });

  beforeAll(async () => {
    app = await createApp(pool, { queue, collectQueue });
    await app.init();
    http = request(app.getHttpServer());
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `ovs-${randomUUID()}@test.local`, password: "correct-horse-battery", name: "ovs" });
    cookie = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    orgId = (await http.post("/api/orgs").set({ Cookie: cookie, Origin: ORIGIN }).send({ name: "Overview states" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  const states: Record<string, string[]> = {
    "no crawl": [],
    "only a failed crawl (no pages)": ["failed"],
    "zero-page completed crawl": ["completed"],
    "running crawl that never produced a page": ["running"],
    "older completed crawl + newer failed one": ["completed", "failed"],
    "older completed + newer running": ["completed", "running"],
  };

  for (const [name, runs] of Object.entries(states)) {
    it(`${name}: overview, three-questions, easy, checklist, actions, suggestions all 200 under 2 s`, async () => {
      const proj = (await http.post("/api/projects").set(hdr()).send({ name: name.slice(0, 20), rootUrl: `https://${randomUUID().slice(0, 8)}.ov.test/` })).body.id as string;
      await withTenant(orgId, async (db) => {
        for (const [i, status] of runs.entries()) {
          await db.query(
            `INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, started_at, finished_at, last_progress_at, failure_reason, created_at)
             VALUES ($1,$2,'v',10,2,$3, now() - interval '1 hour', CASE WHEN $3 IN ('completed','failed') THEN now() - interval '30 minutes' END, now() - interval '30 seconds', CASE WHEN $3 = 'failed' THEN 'Crawl failed: test' END, now() - ($4 || ' minutes')::interval)`,
            [orgId, proj, status, String((runs.length - i) * 5)]);
        }
      }, pool);
      for (const path of ["overview", "three-questions", "easy?lang=en", "onboarding-checklist", "actions", "action-suggestions"]) {
        const t0 = Date.now();
        const res = await http.get(`/api/projects/${proj}/${path}`).set(hdr());
        expect(res.status, `${name}: ${path}`).toBe(200);
        expect(Date.now() - t0, `${name}: ${path} duration`).toBeLessThan(2000);
      }
    });
  }

  it("another tenant gets 404 or 403 for every overview endpoint (negative cross-tenant)", async () => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `ovs2-${randomUUID()}@test.local`, password: "correct-horse-battery", name: "ovs2" });
    const other = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    const proj = (await http.post("/api/projects").set(hdr()).send({ name: "mine", rootUrl: `https://${randomUUID().slice(0, 8)}.ov.test/` })).body.id as string;
    for (const path of ["overview", "three-questions", "easy?lang=en", "onboarding-checklist"]) {
      const r = await http.get(`/api/projects/${proj}/${path}`).set({ Cookie: other, Origin: ORIGIN, "x-org-id": orgId });
      expect([403, 404]).toContain(r.status);
    }
  });
});
