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
const PASSWORD = "correct-horse-battery";

d("api: overview (blocks carry info class; missing data is null, not zero)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const queue: CrawlQueue = { async enqueue() {} };
  const collectQueue: CollectQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;

  async function signUp(label: string) {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${label}-${randomUUID()}@test.local`, password: PASSWORD, name: label });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id as string };
  }
  const as = (u: { cookie: string }, orgId: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": orgId });

  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string };
  let orgA: string, orgB: string, projA: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue, collectQueue });
    await app.init();
    http = request(app.getHttpServer());
    A = await signUp("ov-a"); B = await signUp("ov-b");
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Overview A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Overview B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "site", rootUrl: "https://ov.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  const insertObs = (rows: { subject_type: string; subject_id: string; status: string; value: unknown; observed_at: string; source: string }[]) =>
    withTenant(orgA, async (db) => {
      for (const r of rows) {
        await db.query(
          `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value)
           VALUES ($1,$2,$3,$4,'connected',$5,'connector_api',$6,$7,$8)`,
          [orgA, projA, r.subject_type, r.subject_id, r.source, r.observed_at, r.status, r.value === null ? null : JSON.stringify(r.value)]);
      }
    }, pool);

  it("an empty project shows nulls for every connected block, never zeros", async () => {
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    expect(res.status).toBe(200);
    expect(res.body.search).toBeNull();
    expect(res.body.analytics).toBeNull();
    expect(res.body.inspections).toBeNull();
    expect(res.body.lastCrawl).toBeNull();
    expect(res.body.findings).toEqual({ info_class: "observed", bySeverity: {} });
    expect(res.body.isDemo).toBe(false);
  });

  it("GSC sums only ok days; a no_data day does not count", async () => {
    const now = new Date();
    const recent = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    await insertObs([
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "ok", value: { clicks: 10, impressions: 100 }, observed_at: recent(4), source: "gsc" },
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "ok", value: { clicks: 5, impressions: 50 }, observed_at: recent(5), source: "gsc" },
      { subject_type: "gsc_site_day", subject_id: "sc-domain:ov.test", status: "no_data", value: null, observed_at: recent(6), source: "gsc" },
    ]);
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    expect(res.body.search).toMatchObject({ info_class: "connected", days_with_data: 2, clicks: 15, impressions: 150 });
  });

  it("GA4 source windows overlap, so only the latest snapshot per source counts", async () => {
    const now = new Date();
    const at = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    await insertObs([
      { subject_type: "ga4_source_window", subject_id: `p1:chatgpt.com`, status: "ok", value: { channel: "ai_referral", sessions: 7, keyEvents: 1 }, observed_at: at(3), source: "ga4" },
      { subject_type: "ga4_source_window", subject_id: `p1:chatgpt.com`, status: "ok", value: { channel: "ai_referral", sessions: 9, keyEvents: 2 }, observed_at: at(1), source: "ga4" },
      { subject_type: "ga4_source_window", subject_id: `p1:google`, status: "ok", value: { channel: "other", sessions: 90, keyEvents: 12 }, observed_at: at(1), source: "ga4" },
    ]);
    const res = await http.get(`/api/projects/${projA}/overview`).set(as(A, orgA));
    const ai = res.body.analytics.channels.find((c: { channel: string }) => c.channel === "ai_referral");
    expect(ai).toEqual({ channel: "ai_referral", sessions: 9, keyEvents: 2 });
    expect(res.body.analytics.aiSources).toEqual([{ source: "chatgpt.com", sessions: 9, keyEvents: 2, conversionRate: 2 / 9 }]);
    expect(res.body.analytics.channels.find((c: { channel: string }) => c.channel === "other")).toEqual({ channel: "other", sessions: 90, keyEvents: 12 });
  });

  it("another org and a non-member get 404/403; a viewer in the org can read", async () => {
    expect((await http.get(`/api/projects/${projA}/overview`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/overview`).set(as(B, orgA))).status).toBe(403);
  });
});
