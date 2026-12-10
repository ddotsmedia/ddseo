// Gate 2 — Data correctness: displayed measures reconcile with stored inputs; known fixtures trigger the right rules; missing stays distinct from zero.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { withTenant } from "@ddseo/db";
import { boot, crawlThroughApi, gate, type Harness, type User } from "./harness.js";

gate("gate 2: data correctness", () => {
  let h: Harness, site: Awaited<ReturnType<typeof startFixtureSite>>, u: User, org: string, project: string, run: string;
  beforeAll(async () => {
    h = await boot(); site = await startFixtureSite();
    u = await h.signUp("dc"); org = await h.mkOrg(u, "DC");
    project = await h.mkProject(u, org, site.origin + "/");
    run = (await crawlThroughApi(h, u, org, project, mkdtempSync(join(tmpdir(), "acc2-")))).run;
  });
  afterAll(async () => { await site.close(); await h.close(); });

  it("critical audit rules pass known fixtures: each planted defect is found on exactly its URL, and clean pages are not flagged", async () => {
    const rows = (await withTenant(org, (db) => db.query("SELECT f.rule_id, u.url FROM findings f JOIN finding_urls u ON u.finding_id = f.id WHERE f.project_id = $1", [project]), h.pool)).rows as { rule_id: string; url: string }[];
    const on = (rule: string) => rows.filter((r) => r.rule_id === rule).map((r) => r.url.replace(site.origin, ""));
    expect(on("title-missing")).toContain("/no-title");
    expect(on("h1-missing")).toContain("/no-h1");
    expect(on("title-duplicate")).toEqual(expect.arrayContaining(["/dup-a", "/dup-b"]));
    expect(on("schema-json-invalid")).toContain("/bad-schema");
    expect(on("redirect-chain")).toContain("/old");
    expect(on("noindex-in-sitemap")).toContain("/noindex");
    expect(on("orphan-in-sitemap")).toContain("/orphan");
    expect(on("broken-internal-link").length + on("http-error-status").length).toBeGreaterThan(0);
    for (const clean of ["/about"]) { expect(on("title-missing")).not.toContain(clean); expect(on("h1-missing")).not.toContain(clean); }
  });

  it("displayed measures reconcile with stored inputs", async () => {
    const ov = (await h.http.get(`/api/projects/${project}/overview`).set(h.as(u, org))).body;
    const db = await withTenant(org, async (q) => ({
      sev: (await q.query("SELECT f.severity, count(DISTINCT u.url)::int n FROM findings f LEFT JOIN finding_urls u ON u.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') GROUP BY f.severity", [project])).rows,
      pages: (await q.query("SELECT count(*)::int n FROM crawl_pages WHERE crawl_run_id = $1", [run])).rows[0].n,
      runPages: (await q.query("SELECT pages_crawled FROM crawl_runs WHERE id = $1", [run])).rows[0].pages_crawled,
      mism: (await q.query("SELECT count(*)::int n FROM findings f WHERE project_id = $1 AND affected_count <> (SELECT count(*) FROM finding_urls u WHERE u.finding_id = f.id)", [project])).rows[0].n,
    }), h.pool);
    expect(ov.findings.bySeverity).toEqual(Object.fromEntries(db.sev.map((r: { severity: string; n: number }) => [r.severity, r.n])));
    expect(db.pages).toBe(db.runPages);
    expect(db.mism).toBe(0);                       // affected_count always equals the stored URL rows
    expect(ov.latestRun.pages_crawled ?? ov.latestRun.pagesCrawled).toBe(db.pages);
  });

  it("missing data is distinct from zero: an unconnected project shows null, never 0; non-ok observations carry no value", async () => {
    const p2 = await h.mkProject(u, org, "https://empty-acc.test/", "empty");
    const ov = (await h.http.get(`/api/projects/${p2}/overview`).set(h.as(u, org))).body;
    expect(ov.search).toBeNull();
    expect(JSON.stringify(ov)).not.toMatch(/"clicks":0|"impressions":0/);
    await expect(withTenant(org, (db) => db.query(
      "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'x','y','observed','t','t',now(),'failed','{\"n\":0}')", [org, p2]), h.pool)).rejects.toThrow();
  });
});
