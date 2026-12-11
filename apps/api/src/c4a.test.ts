import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: complete SEO chunk C4a (redirect cleanup, duplicate fixes, CWV list, six-step audit)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const noQ = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>, h: ReturnType<typeof request>;
  let A: { cookie: string; id: string }, B: { cookie: string; id: string }, V: { cookie: string; id: string };
  let orgA: string, orgB: string, projA: string, projB: string, runA: string;
  const mk = async (l: string) => {
    const email = `${l}-${randomUUID()}@c4a-test.com`;
    const res = await h.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: "correct-horse-battery", name: l });
    return { id: res.body.user.id as string, cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: { cookie: string }, name: string) => (await h.post("/api/orgs").set(as(u)).send({ name })).body.id as string;
  const mkProject = async (u: { cookie: string }, org: string, root: string) => (await h.post("/api/projects").set(as(u, org)).send({ name: root, rootUrl: `https://${root}/` })).body.id as string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: noQ, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ } as never);
    await app.init(); h = request(app.getHttpServer());
    A = await mk("c4a-a"); B = await mk("c4a-b"); V = await mk("c4a-v");
    orgA = await mkOrg(A, "C4a A"); orgB = await mkOrg(B, "C4a B");
    projA = await mkProject(A, orgA, "a-c4a.test"); projB = await mkProject(B, orgB, "b-c4a.test");
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.id]), pool);
    runA = await withTenant(orgA, async (db) => {
      const run = (await db.query<{ id: string }>("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, pages_crawled, finished_at) VALUES ($1,$2,'t',50,3,'completed',3, now()) RETURNING id", [orgA, projA])).rows[0]!.id;
      for (const [u, s] of [["https://a-c4a.test/shoes", 200], ["https://a-c4a.test/shoes-red", 200], ["https://a-c4a.test/old-shoes", 404]] as const)
        await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, status_code, fetch_status, content_type, title, meta_robots, fetched_at, page_signals) VALUES ($1,$2,$3,1,$4,'ok','text/html','T',NULL,now(),'{}')", [orgA, run, u, s]);
      const chain = await db.query<{ id: string }>("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence, template_key) VALUES ($1,$2,'redirect-chain',1,'medium',1,1,$3,$3,'{}','t') RETURNING id", [orgA, projA, run]);
      await db.query("INSERT INTO finding_urls (org_id, finding_id, url, detail) VALUES ($1,$2,'https://a-c4a.test/a',$3)", [orgA, chain.rows[0]!.id, JSON.stringify({ hops: ["https://a-c4a.test/a", "https://a-c4a.test/b", "https://a-c4a.test/shoes"] })]);
      const broken = await db.query<{ id: string }>("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence, template_key) VALUES ($1,$2,'http-error-status',1,'high',1,1,$3,$3,'{}','t') RETURNING id", [orgA, projA, run]);
      await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,'https://a-c4a.test/old-shoes')", [orgA, broken.rows[0]!.id]);
      return run;
    }, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("redirect cleanup: one batch with chains collapsed; preview works, file needs approval; viewer cannot suggest", async () => {
    expect((await h.post(`/api/projects/${projA}/redirect-cleanup/suggest`).set(as(V, orgA))).status).toBe(403);
    const s = await h.post(`/api/projects/${projA}/redirect-cleanup/suggest`).set(as(A, orgA));
    expect(s.status).toBe(200);
    expect(s.body.ready).toBeGreaterThanOrEqual(2);
    const q = (await h.get(`/api/projects/${projA}/fix-queue?kind=redirect_cleanup`).set(as(A, orgA))).body as { id: string; payload: { rows: { from: string; to: string; hops: number }[] } }[];
    const batch = q[0]!;
    expect(batch.payload.rows.find((r) => r.from === "https://a-c4a.test/a")).toMatchObject({ to: "https://a-c4a.test/shoes", hops: 2 });
    const preview = await h.get(`/api/projects/${projA}/fix-queue/${batch.id}/export?format=apache&preview=1`).set(as(A, orgA));
    expect(preview.status).toBe(200);
    expect(preview.body.approved).toBe(false);
    expect(preview.body.body).toContain("Redirect 301 /a https://a-c4a.test/shoes");
    expect((await h.get(`/api/projects/${projA}/fix-queue/${batch.id}/export?format=apache`).set(as(A, orgA))).status).toBe(400);
    expect((await h.patch(`/api/projects/${projA}/fix-queue/${batch.id}`).set(as(V, orgA)).send({ status: "approved" })).status).toBe(403);
    expect((await h.patch(`/api/projects/${projA}/fix-queue/${batch.id}`).set(as(A, orgA)).send({ status: "approved" })).status).toBe(200);
    const file = await h.get(`/api/projects/${projA}/fix-queue/${batch.id}/export?format=cloudflare`).set(as(A, orgA));
    expect(file.status).toBe(200);
    expect(file.headers["content-disposition"]).toContain("ddseo-redirects.cloudflare.csv");
  });

  it("cross-tenant: workspace B cannot read, decide or export workspace A's batch", async () => {
    const q = (await h.get(`/api/projects/${projA}/fix-queue`).set(as(A, orgA))).body as { id: string }[];
    expect((await h.get(`/api/projects/${projA}/fix-queue`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/fix-queue/${q[0]!.id}/export?format=nginx&preview=1`).set(as(B, orgB))).status).toBe(404);
    expect((await h.patch(`/api/projects/${projA}/fix-queue/${q[0]!.id}`).set(as(B, orgB)).send({ status: "dismissed" })).status).toBe(404);
    expect((await h.post(`/api/projects/${projB}/duplicate-fixes/suggest`).set(as(A, orgA))).status).toBe(404);
  });

  it("duplicate fixes: one canonical proposal per duplicate group, approval queue", async () => {
    await withTenant(orgA, async (db) => {
      const f = await db.query<{ id: string }>("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence, template_key) VALUES ($1,$2,'title-duplicate',1,'medium',0.9,2,$3,$3,'{}','t') RETURNING id", [orgA, projA, runA]);
      await db.query("INSERT INTO finding_urls (org_id, finding_id, url) VALUES ($1,$2,'https://a-c4a.test/shoes'),($1,$2,'https://a-c4a.test/shoes-red')", [orgA, f.rows[0]!.id]);
    }, pool);
    const r = await h.post(`/api/projects/${projA}/duplicate-fixes/suggest`).set(as(A, orgA));
    expect(r.status).toBe(200);
    expect(r.body.proposed).toBeGreaterThanOrEqual(1);
    const c = (await h.get(`/api/projects/${projA}/fix-queue?kind=canonical`).set(as(A, orgA))).body as { payload: { plan: { target: string | null; info_class: string } } }[];
    expect(c[0]!.payload.plan.info_class).toBe("generated");
  });

  it("CWV fix list: sample pages labelled as sample until PSI data exists; no score in the audit", async () => {
    const cwv = await h.get(`/api/projects/${projA}/cwv-fixes?lang=ar`).set(as(A, orgA));
    expect(cwv.status).toBe(200);
    expect(cwv.body).toMatchObject({ source: "sample", sample: true });
    expect(cwv.body.pages[0].fixes[0].info_class).toBe("estimated");
    const audit = await h.get(`/api/projects/${projA}/client-audit`).set(as(A, orgA));
    expect(audit.status).toBe(200);
    expect(audit.body.steps.map((s: { key: string }) => s.key)).toEqual(["crawl", "speed", "titles", "content", "links", "plan"]);
    expect(audit.body.steps[1].status).toBe("no_data");
    expect(JSON.stringify(audit.body)).not.toMatch(/"score"/);
  });

  it("the six-step audit is reused by the share link and the print page; client-audit carries the agency brand slot", async () => {
    expect((await h.get(`/api/projects/${projA}/client-audit`).set(as(A, orgA))).body).toHaveProperty("brand", null);
    const sh = await h.post(`/api/projects/${projA}/report-share`).set(as(A, orgA)).send({});
    expect(sh.status).toBeLessThan(300);
    const pub = await h.get(`/api/public/shared/${sh.body.token}?lang=ar`);
    expect(pub.status).toBe(200);
    expect(pub.body.audit.steps.map((x: { key: string }) => x.key)).toEqual(["crawl", "speed", "titles", "content", "links", "plan"]);
    expect(pub.body.audit.lang).toBe("ar");
    const doc = await h.get(`/api/projects/${projA}/white-label-report?lang=en`).set(as(A, orgA));
    expect(doc.text).toContain("1 Crawl"); expect(doc.text).toContain("6 Action plan");
  });

  it("cross-tenant: workspace B cannot read A's CWV list or audit", async () => {
    expect((await h.get(`/api/projects/${projA}/client-audit`).set(as(B, orgB))).status).toBe(404);
    expect((await h.get(`/api/projects/${projA}/cwv-fixes`).set(as(B, orgB))).status).toBe(404);
  });
});
