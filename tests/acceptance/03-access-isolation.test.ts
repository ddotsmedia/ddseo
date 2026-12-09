// Gate 3 — Access isolation: cross-tenant reads, writes, jobs, evidence objects, report links; revocation works.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { withTenant } from "@ddseo/db";
import { boot, crawlThroughApi, gate, type Harness, type User } from "./harness.js";

gate("gate 3: access isolation", () => {
  let h: Harness, site: Awaited<ReturnType<typeof startFixtureSite>>;
  let A: User, B: User, orgA: string, orgB: string, projA: string, projB: string, runA: string, findingA: string, actionA: string, cohortA: string;
  beforeAll(async () => {
    h = await boot(); site = await startFixtureSite();
    [A, B] = [await h.signUp("a"), await h.signUp("b")];
    [orgA, orgB] = [await h.mkOrg(A, "A"), await h.mkOrg(B, "B")];
    projA = await h.mkProject(A, orgA, site.origin + "/"); projB = await h.mkProject(B, orgB, "https://b-acc.test/");
    runA = (await crawlThroughApi(h, A, orgA, projA, mkdtempSync(join(tmpdir(), "acc3-")))).run;
    findingA = (await h.http.get(`/api/projects/${projA}/findings`).set(h.as(A, orgA))).body[0].id;
    actionA = (await h.http.post(`/api/projects/${projA}/actions`).set(h.as(A, orgA)).send({ title: "t", findingId: findingA })).body.id;
    await h.http.post(`/api/projects/${projA}/keyword-sets`).set(h.as(A, orgA)).send({ name: "k", keywords: [{ text: "secret keyword", lang: "en" }] });
    cohortA = (await h.http.post(`/api/projects/${projA}/cohorts`).set(h.as(A, orgA)).send({ name: "c", lang: "en", region: "AE", prompts: ["best x"], aliases: [{ alias: "AcmeA" }] })).body.id;
    await h.http.put(`/api/projects/${projA}/brand-facts`).set(h.as(A, orgA)).send({ name: "A Co", url: "https://a.test", services: ["x"], locations: ["Dubai"], sameAs: [] });
  });
  afterAll(async () => { await site.close(); await h.close(); });

  const reads = (): [string, string][] => [
    ["crawl run", `/api/crawl-runs/${runA}`], ["report html", `/api/crawl-runs/${runA}/report?format=html`], ["report pdf", `/api/crawl-runs/${runA}/report?format=pdf`],
    ["finding", `/api/findings/${findingA}`], ["action", `/api/actions/${actionA}`], ["validations", `/api/actions/${actionA}/validations`],
    ["cohort metrics", `/api/cohorts/${cohortA}/metrics`], ["cohort answers", `/api/cohorts/${cohortA}/answers`], ["cohort insights", `/api/cohorts/${cohortA}/insights`],
    ["project", `/api/projects/${projA}`], ["overview", `/api/projects/${projA}/overview`], ["findings list", `/api/projects/${projA}/findings`], ["keyword sets", `/api/projects/${projA}/keyword-sets`],
    ["brand facts", `/api/projects/${projA}/brand-facts`], ["crawl runs", `/api/projects/${projA}/crawl-runs`],
  ];

  it("reads: B can neither see A's objects through B's own org nor by naming A's org", async () => {
    for (const [name, path] of reads()) {
      const own = await h.http.get(path).set(h.as(B, orgB));
      expect([200, 404], `${name} via own org`).toContain(own.status);
      if (own.status === 200) { const t = JSON.stringify(own.body); expect(t, `${name} leaked`).not.toMatch(/secret keyword|A Co|AcmeA/); if (Array.isArray(own.body)) expect(own.body, `${name} list`).toHaveLength(0); }
      expect((await h.http.get(path).set(h.as(B, orgA))).status, `${name} via A's org`).toBe(403);
      expect((await h.http.get(path).set({ Cookie: "", Origin: "http://localhost:3010", "x-org-id": orgA })).status, `${name} unauthenticated`).toBe(401);
    }
  });

  it("writes and jobs: B cannot create work in A's project; no job is queued for A", async () => {
    const before = h.jobs.length;
    const attempts = [
      h.http.post(`/api/projects/${projA}/crawl-runs`).set(h.as(B, orgB)).send({}), h.http.post(`/api/projects/${projA}/crawl-runs`).set(h.as(B, orgA)).send({}),
      h.http.post(`/api/projects/${projA}/actions`).set(h.as(B, orgB)).send({ title: "x" }), h.http.post(`/api/projects/${projA}/keyword-sets`).set(h.as(B, orgB)).send({ name: "x", keywords: [{ text: "x", lang: "en" }] }),
      h.http.post(`/api/projects/${projA}/cohorts`).set(h.as(B, orgB)).send({ name: "x", lang: "en", region: "AE", prompts: ["p"], aliases: [{ alias: "al" }] }),
      h.http.put(`/api/projects/${projA}/brand-facts`).set(h.as(B, orgB)).send({ name: "evil", url: "https://evil.test" }), h.http.patch(`/api/projects/${projA}`).set(h.as(B, orgB)).send({ name: "pwned" }),
      h.http.post(`/api/projects/${projA}/archive`).set(h.as(B, orgB)), h.http.post(`/api/actions/${actionA}/status`).set(h.as(B, orgB)).send({ status: "todo" }),
      h.http.post(`/api/actions/${actionA}/assign`).set(h.as(B, orgB)).send({ userId: B.userId }), h.http.post(`/api/actions/${actionA}/request-verification`).set(h.as(B, orgB)),
      h.http.post(`/api/cohorts/${cohortA}/collect`).set(h.as(B, orgB)),
    ];
    for (const r of await Promise.all(attempts)) expect([400, 403, 404, 409, 503]).toContain(r.status);
    expect(h.jobs.length).toBe(before);
    const p = (await h.http.get(`/api/projects/${projA}`).set(h.as(A, orgA))).body;
    expect(p.name).toBe("site"); expect(p.archived_at).toBeNull();
    expect((await withTenant(orgA, (db) => db.query("SELECT technical_status, owner_user_id FROM actions WHERE id = $1", [actionA]), h.pool)).rows[0]).toMatchObject({ owner_user_id: null });
  });

  it("database layer: the runtime role sees nothing of another org without its context, and cannot write across orgs", async () => {
    const none = (await h.pool.query("SELECT count(*)::int n FROM findings")).rows[0].n;
    expect(none).toBe(0);                                                                       // no app.org_id set = no rows
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'x',1,'low','/',0.5,1,$3,$3,'{}')", [orgB, projA, runA]), h.pool)).rejects.toThrow();   // composite FK: B cannot attach rows to A's project
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'x',1,'low','/',0.5,1,$3,$3,'{}')", [orgA, projA, runA]), h.pool)).rejects.toThrow();   // RLS: B cannot write A's org_id
    void projB;
  });

  it("revocation: removing a member or signing out ends access immediately", async () => {
    const M = await h.signUp("member");
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'analyst')", [orgA, M.userId]), h.pool);
    expect((await h.http.get(`/api/projects/${projA}`).set(h.as(M, orgA))).status).toBe(200);
    await withTenant(orgA, (db) => db.query("DELETE FROM memberships WHERE org_id = $1 AND user_id = $2", [orgA, M.userId]), h.pool);
    expect((await h.http.get(`/api/projects/${projA}`).set(h.as(M, orgA))).status).toBe(403);
    expect((await h.http.get(`/api/crawl-runs/${runA}/report?format=html`).set(h.as(M, orgA))).status).toBe(403);
    await h.http.post("/api/auth/sign-out").set({ Cookie: B.cookie, Origin: "http://localhost:3010" }).send({});
    expect((await h.http.get("/api/orgs").set({ Cookie: B.cookie, Origin: "http://localhost:3010" })).status).toBe(401);
  });
});
