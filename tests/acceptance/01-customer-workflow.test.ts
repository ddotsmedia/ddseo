// Gate 1 — Customer workflow (automated part): onboard a site, crawl it, get a finding, assign and verify an action, produce a report.
// The human part ("five partner agencies independently onboard multiple sites") cannot be automated; see docs/ACCEPTANCE.md.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { FilesystemStorage } from "@ddseo/shared";
import { runCrawlJob } from "../../apps/worker/src/pipeline.js";
import { boot, gate, type Harness } from "./harness.js";

gate("gate 1: customer workflow", () => {
  let h: Harness, site: Awaited<ReturnType<typeof startFixtureSite>>;
  const dir = mkdtempSync(join(tmpdir(), "acc1-"));
  beforeAll(async () => { h = await boot(); site = await startFixtureSite(); process.env.EVIDENCE_DIR = dir; });
  afterAll(async () => { await site.close(); await h.close(); });

  it("sign up → org → project → crawl → finding → action → assign → verification request → frozen report", async () => {
    const u = await h.signUp("agency"), mate = await h.signUp("mate");
    const org = await h.mkOrg(u, "Agency");
    const { withTenant } = await import("@ddseo/db");
    await withTenant(org, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'analyst')", [org, mate.userId]), h.pool);
    const project = await h.mkProject(u, org, site.origin + "/", "Client site");
    expect(project).toBeTruthy();

    const run = (await h.http.post(`/api/projects/${project}/crawl-runs`).set(h.as(u, org)).send({ maxPages: 40 })).body.id as string;
    expect(h.jobs).toContainEqual({ orgId: org, runId: run });
    const out = await runCrawlJob(org, run, { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, pool: h.pool, storage: new FilesystemStorage(dir) });
    expect(out.status).toBe("completed");

    const findings = (await h.http.get(`/api/projects/${project}/findings`).set(h.as(u, org))).body as { id: string; rule_id: string; severity: string }[];
    expect(findings.length).toBeGreaterThan(3);
    const first = findings[0]!;
    const action = (await h.http.post(`/api/projects/${project}/actions`).set(h.as(u, org)).send({ title: "Fix it", findingId: first.id })).body;
    expect(action.id).toBeTruthy();
    expect((await h.http.post(`/api/actions/${action.id}/assign`).set(h.as(u, org)).send({ userId: mate.userId })).status).toBe(201);
    expect((await h.http.post(`/api/actions/${action.id}/status`).set(h.as(u, org)).send({ status: "in_progress" })).status).toBe(201);
    const v = await h.http.post(`/api/actions/${action.id}/request-verification`).set(h.as(u, org));
    expect(v.body).toMatchObject({ technicalStatus: "awaiting_verification" });
    expect(h.jobs.some((j) => j.runId === v.body.crawlRunId)).toBe(true);

    const rep = await h.http.get(`/api/crawl-runs/${run}/report?format=html`).set(h.as(u, org));
    expect(rep.status).toBe(200);
    expect(rep.text).toContain("Client site");
    expect(rep.headers["content-security-policy"]).toContain("default-src 'none'");
    const ov = (await h.http.get(`/api/projects/${project}/overview`).set(h.as(u, org)));
    expect(ov.status).toBe(200);
  });

  it("time to first finding on a small site is well inside the 30-minute onboarding target (provider queues excluded)", async () => {
    const u = await h.signUp("timer"), org = await h.mkOrg(u, "Timer");
    const t0 = Date.now();
    const project = await h.mkProject(u, org, site.origin + "/", "Timed");
    const run = (await h.http.post(`/api/projects/${project}/crawl-runs`).set(h.as(u, org)).send({ maxPages: 40 })).body.id as string;
    await runCrawlJob(org, run, { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, pool: h.pool });
    expect((await h.http.get(`/api/projects/${project}/findings`).set(h.as(u, org))).body.length).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(60_000);
  });
});
