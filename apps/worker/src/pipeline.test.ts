import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FilesystemStorage, readEvidence } from "@ddseo/shared";
import { createOrganisation, withTenant } from "@ddseo/db";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { RULESET_VERSION, runAudit, freezeSnapshot } from "@ddseo/audit-rules";
import { createProject, createCrawlRun, loadPages, purgeExpiredEvidence } from "./repo.js";
import { runCrawlJob } from "./pipeline.js";
import { crawlQueue, enqueueCrawl, startCrawlWorker, redisConnection } from "./queue.js";

const ready = process.env.DATABASE_URL && process.env.REDIS_URL;
const d = ready ? describe : describe.skip;
const guard = { allowLoopbackForTesting: true };

d("thin slice: crawl → finding → action → verified fix (blueprint §13)", () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  let orgId: string, projectId: string;
  /** One active project per org+domain: the fixture host is shared, so tests archive the previous one first. */
  const freshProject = (name: string, url: string) => withTenant(orgId, async (db) => {
    await db.query("UPDATE projects SET archived_at = now() WHERE domain = $1 AND archived_at IS NULL", [new URL(url).hostname]);
    return createProject(db, orgId, name, url);
  }, pool);

  const q = <T = any>(sql: string, p: unknown[] = []) => withTenant(orgId, async (db) => (await db.query(sql, p)).rows as T[], pool);
  const newRun = () => withTenant(orgId, (db) => createCrawlRun(db, orgId, projectId, { ruleVersion: RULESET_VERSION, maxPages: 200, maxDepth: 5 }), pool);

  beforeAll(async () => {
    site = await startFixtureSite();
    orgId = await createOrganisation("E2E Agency", {}, pool);
    projectId = await withTenant(orgId, (db) => createProject(db, orgId, "fixture", `${site.origin}/`), pool);
  });
  afterAll(async () => { await site.close(); await pool.end(); });

  it("first crawl stores pages, observations and grouped findings", async () => {
    const run = await newRun();
    const r = await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool });
    expect(r.status).toBe("completed");
    const [{ n }] = await q("SELECT count(*)::int AS n FROM crawl_pages WHERE crawl_run_id = $1", [run]);
    expect(n).toBe(r.pages);
    const rules = (await q("SELECT rule_id FROM findings WHERE project_id = $1", [projectId])).map((x) => x.rule_id);
    expect(rules).toEqual(expect.arrayContaining(["title-missing", "http-error-status", "schema-json-invalid"]));
    const failedObs = await q("SELECT count(*)::int AS n FROM observations WHERE status <> 'ok' AND value IS NOT NULL");
    expect(failedObs[0].n).toBe(0);
  });

  it("a crawl that throws marks the run failed with a reason immediately", async () => {
    const run = await newRun();
    const storage = { put: async () => { throw new Error("EACCES: permission denied, mkdir 'data'"); }, get: async () => null, delete: async () => {} };
    await expect(runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool, storage })).rejects.toThrow(/EACCES/);
    const [r] = await q("SELECT status, failure_reason FROM crawl_runs WHERE id = $1", [run]);
    expect(r.status).toBe("failed");
    expect(r.failure_reason).toMatch(/EACCES/);
  });

  it("after the fix, a recrawl verifies the action with evidence", async () => {
    const [f] = await q("SELECT id FROM findings WHERE project_id = $1 AND rule_id = 'title-missing'", [projectId]);
    const [a] = await q(
      "INSERT INTO actions (org_id, project_id, finding_id, title, priority_components, priority_score, technical_status) VALUES ($1,$2,$3,'Add title to /no-title','{}',70,'awaiting_verification') RETURNING id",
      [orgId, projectId, f.id]);
    site.override("/no-title", `<html><head><title>Now titled</title><link rel="canonical" href="${site.origin}/no-title"></head><body><h1>Fixed</h1></body></html>`);
    const run2 = await newRun();
    const pinged: { host: string; urls: string[] }[] = [];
    await runCrawlJob(orgId, run2, { guard, perHostIntervalMs: 0, pool, onVerifiedUrls: async (host, urls) => { pinged.push({ host, urls }); } });
    expect(pinged).toHaveLength(1);
    expect(pinged[0]!.urls).toEqual([`${site.origin}/no-title`]);
    const [act] = await q("SELECT technical_status FROM actions WHERE id = $1", [a.id]);
    expect(act.technical_status).toBe("verified");
    const [fd] = await q("SELECT state, resolved_at FROM findings WHERE id = $1", [f.id]);
    expect(fd.state).toBe("resolved");
    expect(fd.resolved_at).toBeTruthy();   // drives "wins this week" and the progress tracker
    const snaps = await q("SELECT resolved_count FROM progress_snapshots WHERE project_id = $1 AND source = 'crawl' ORDER BY created_at DESC LIMIT 1", [projectId]);
    expect(snaps[0].resolved_count).toBeGreaterThanOrEqual(1);
    const [v] = await q("SELECT passed, evidence FROM validations WHERE action_id = $1", [a.id]);
    expect(v.passed).toBe(true);
    expect(v.evidence.rechecked_urls).toContain(`${site.origin}/no-title`);
  });

  it("an unfixed issue fails verification instead of being marked done", async () => {
    const [f] = await q("SELECT id FROM findings WHERE project_id = $1 AND rule_id = 'schema-json-invalid'", [projectId]);
    const [a] = await q("INSERT INTO actions (org_id, project_id, finding_id, title, priority_components, priority_score, technical_status) VALUES ($1,$2,$3,'Fix JSON-LD','{}',50,'awaiting_verification') RETURNING id", [orgId, projectId, f.id]);
    await runCrawlJob(orgId, await newRun(), { guard, perHostIntervalMs: 0, pool });
    const [act] = await q("SELECT technical_status FROM actions WHERE id = $1", [a.id]);
    expect(act.technical_status).toBe("failed_verification");
  });

  it("a partial crawl never resolves findings it could not recheck", async () => {
    const [before] = await q("SELECT count(*)::int AS n FROM findings WHERE project_id = $1 AND state = 'open'", [projectId]);
    const run = await withTenant(orgId, (db) => createCrawlRun(db, orgId, projectId, { ruleVersion: RULESET_VERSION, maxPages: 1, maxDepth: 0 }), pool);
    await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool });
    const [after] = await q("SELECT count(*)::int AS n FROM findings WHERE project_id = $1 AND state IN ('open')", [projectId]);
    expect(after.n).toBe(before.n);
  });

  it("an interrupted job resumes from its checkpoint", async () => {
    const run = await newRun();
    let n = 0;
    const r1 = await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, concurrency: 1, pool, shouldStop: () => ++n > 8 });
    expect(r1.status).toBe("interrupted");
    const r2 = await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, concurrency: 1, pool });
    expect(r2.status).toBe("completed");
    const [{ dupes }] = await q("SELECT count(*) - count(DISTINCT url) AS dupes FROM crawl_pages WHERE crawl_run_id = $1", [run]);
    expect(Number(dupes)).toBe(0);
  });

  it("BullMQ: duplicate submits run once; the job completes", async () => {
    // Private queue per test (unique name): no leftover jobs, no other worker can take the job. Completion is awaited on the worker event registered BEFORE enqueueing, no fixed sleeps.
    const name = `ddseo-crawl-test-${randomUUID()}`;
    const queue = crawlQueue(redisConnection(), name);
    const worker = startCrawlWorker({ guard, perHostIntervalMs: 0, pool }, redisConnection(), name);
    try {
      await worker.waitUntilReady();
      const run = await newRun();
      const finished: string[] = [];
      const settled = new Promise<void>((resolve, reject) => {
        worker.on("completed", (job) => { finished.push(job.id ?? ""); resolve(); });
        worker.on("failed", (_job, err) => reject(err));
      });
      const j1 = await enqueueCrawl(queue, { orgId, runId: run });
      const j2 = await enqueueCrawl(queue, { orgId, runId: run });
      expect(j1.id).toBe(j2.id);
      await settled;
      expect((await q<{ status: string }>("SELECT status FROM crawl_runs WHERE id = $1", [run]))[0]?.status).toBe("completed");
      const counts = await queue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
      expect(finished).toEqual([j1.id]);
      expect(counts).toMatchObject({ waiting: 0, active: 0, failed: 0, delayed: 0, completed: 1 });
    } finally { await worker.close(); await queue.obliterate({ force: true }); await queue.close(); }
  }, 120_000);

  it("migration 0007: page signals and security headers round-trip through storage", async () => {
    const [run] = await q<{ id: string }>("SELECT crawl_run_id AS id FROM crawl_pages WHERE org_id = $1 AND depth = 0 LIMIT 1", [orgId]);
    const pages = await withTenant(orgId, (db) => loadPages(db, run!.id), pool);
    const home = pages.find((p) => p.depth === 0)!;
    expect(home.signals.wordCount).toBeGreaterThan(0);
    expect(home.signals.canonicalCount).toBe(1);
    expect(home.signals.policyLinks).toEqual({ about: expect.any(Boolean), contact: expect.any(Boolean), privacy: expect.any(Boolean) });
    expect(Object.keys(home.securityHeaders).sort()).toEqual(["csp", "hsts", "xContentTypeOptions", "xFrameOptions"]);
    expect(home.botMetaRobots).toEqual({});
  });

  it("the crawl heartbeat (last_progress_at) is set while pages are saved", async () => {
    const [r] = await q<{ last_progress_at: Date | null; started_at: Date }>("SELECT last_progress_at, started_at FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC LIMIT 1", [projectId]);
    expect(r!.last_progress_at).not.toBeNull();
    expect(r!.last_progress_at!.getTime()).toBeGreaterThanOrEqual(r!.started_at.getTime());
  });

  it("report snapshot is built from stored pages and lists the open findings", async () => {
    const [run] = await q<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId]);
    const pages = await withTenant(orgId, (db) => loadPages(db, run!.id), pool);
    const findings = runAudit(pages, [], undefined, null);
    const snap = freezeSnapshot(findings, { projectName: "fixture", createdAt: new Date().toISOString(), isDemo: false });
    expect(snap.findingIds.length).toBe(findings.length);
    // title-missing was fixed by the earlier verification test; schema-json-invalid is still present in the fixture.
    expect(snap.html).toContain("schema-json-invalid");
    expect(snap.html).not.toContain("Sample data");
  });

  it("a 302 that stays in place for 3 completed crawls becomes a persistent-temporary-redirect finding", async () => {
    const pid = await freshProject("hop", `${site.origin}/hop-start`);
    const crawlOnce = async () => runCrawlJob(orgId, await withTenant(orgId, (db) => createCrawlRun(db, orgId, pid, { ruleVersion: RULESET_VERSION, maxPages: 20, maxDepth: 2 }), pool), { guard, perHostIntervalMs: 0, pool });
    const found = async () => (await q("SELECT 1 FROM findings WHERE project_id = $1 AND rule_id = 'temporary-redirect-persistent'", [pid])).length;
    await crawlOnce(); await crawlOnce();
    expect(await found()).toBe(0);
    await crawlOnce();
    expect(await found()).toBe(1);
  });

  it("probes and evidence: external 404 becomes a finding; page HTML is stored with sha256 and purged after expiry", async () => {
    const pid = await freshProject("probed", `${site.origin}/`);
    const store = new FilesystemStorage(await mkdtemp(join(tmpdir(), "ddseo-evidence-")));
    const probes = { headStatus: async (u: string) => (u.includes("example.com") ? 404 : 200), httpProbe: async () => ({ status: null }), tlsValidTo: async () => null };
    const run = await withTenant(orgId, (db) => createCrawlRun(db, orgId, pid, { ruleVersion: RULESET_VERSION, maxPages: 50, maxDepth: 3 }), pool);
    await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool, probes, storage: store, evidenceRetainDays: 7 });

    const broken = await q("SELECT 1 FROM findings WHERE project_id = $1 AND rule_id = 'broken-external-link'", [pid]);
    expect(broken.length).toBe(1);

    const [row] = await q("SELECT evidence_key, evidence_sha256, evidence_bytes, evidence_expires_at FROM crawl_pages WHERE crawl_run_id = $1 AND depth = 0", [run]);
    expect(row.evidence_key).toMatch(/^evidence\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
    const ref = { key: row.evidence_key, sha256: row.evidence_sha256, bytes: row.evidence_bytes, expiresAt: new Date(row.evidence_expires_at).toISOString() };
    expect(new TextDecoder().decode((await readEvidence(store, ref))!)).toContain("<title>Home</title>");
    expect(new Date(ref.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);

    await q("UPDATE crawl_pages SET evidence_expires_at = now() - interval '1 day' WHERE crawl_run_id = $1", [run]);
    const removed = await withTenant(orgId, (db) => purgeExpiredEvidence(db, store), pool);
    expect(removed).toBeGreaterThan(0);
    expect(await store.get(ref.key)).toBeNull();
    const [after] = await q("SELECT count(*)::int AS n FROM crawl_pages WHERE crawl_run_id = $1 AND evidence_key IS NOT NULL", [run]);
    expect(after.n).toBe(0);
  });

  it("report snapshot HTML is stored per run and points at the run", async () => {
    const pid = await freshProject("report", `${site.origin}/`);
    const store = new FilesystemStorage(await mkdtemp(join(tmpdir(), "ddseo-report-")));
    const run = await withTenant(orgId, (db) => createCrawlRun(db, orgId, pid, { ruleVersion: RULESET_VERSION, maxPages: 50, maxDepth: 3 }), pool);
    const r = await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool, storage: store });
    expect(r.reportKey?.startsWith("evidence/")).toBe(true);
    const html = new TextDecoder().decode((await store.get(r.reportKey!))!);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("schema-json-invalid");
    const [row] = await q("SELECT report_key FROM crawl_runs WHERE id = $1", [run]);
    expect(row.report_key).toBe(r.reportKey);
  });

  it("renders the report to PDF with Chromium and stores it; a renderer failure does not fail the crawl", async () => {
    const pid = await freshProject("pdf", `${site.origin}/`);
    const store = new FilesystemStorage(await mkdtemp(join(tmpdir(), "ddseo-pdf-")));
    const mk = () => withTenant(orgId, (db) => createCrawlRun(db, orgId, pid, { ruleVersion: RULESET_VERSION, maxPages: 20, maxDepth: 2 }), pool);
    const run = await mk();
    const { renderHtmlToPdf } = await import("./pdf.js");
    await runCrawlJob(orgId, run, { guard, perHostIntervalMs: 0, pool, storage: store, renderPdf: renderHtmlToPdf });
    const [row] = await q("SELECT report_pdf_key FROM crawl_runs WHERE id = $1", [run]);
    const pdf = (await store.get(row.report_pdf_key))!;
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    const run2 = await mk();
    const r2 = await runCrawlJob(orgId, run2, { guard, perHostIntervalMs: 0, pool, storage: store, renderPdf: async () => { throw new Error("no chromium"); } });
    expect(r2.status).toBe("completed");
    expect((await q("SELECT report_pdf_key FROM crawl_runs WHERE id = $1", [run2]))[0].report_pdf_key).toBeNull();
  }, 60_000);

  it("org isolation holds for crawl data", async () => {
    const other = await createOrganisation("Other", {}, pool);
    const rows = await withTenant(other, async (db) => (await db.query("SELECT count(*)::int AS n FROM crawl_pages")).rows[0].n, pool);
    expect(rows).toBe(0);
  });
});
