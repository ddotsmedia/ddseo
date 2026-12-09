import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import type { CrawlJobData, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";
const PASSWORD = "correct-horse-battery";

d("api: crawl runs, findings, actions, validations (tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: CrawlJobData[] = [];
  const queue: CrawlQueue & { fail: boolean } = { fail: false, async enqueue(j) { if (this.fail) throw new Error("redis down"); jobs.push(j); } };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;

  async function signUp(label: string) {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${label}-${randomUUID()}@test.local`, password: PASSWORD, name: label });
    expect(res.status).toBe(200);
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id as string };
  }
  const as = (u: { cookie: string }, orgId: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": orgId });
  const mkOrg = async (u: { cookie: string }, name: string) => (await http.post("/api/orgs").set({ Cookie: u.cookie, Origin: ORIGIN }).send({ name })).body.id as string;
  const mkProject = async (u: { cookie: string }, org: string) => (await http.post("/api/projects").set(as(u, org)).send({ name: "site", rootUrl: "https://site.test/" })).body.id as string;

  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string }, V: { cookie: string; userId: string };
  let orgA: string, orgB: string, projA: string, projB: string, runA: string, findingA: string, actionA: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue });
    await app.init();
    http = request(app.getHttpServer());
    [A, B, V] = [await signUp("a"), await signUp("b"), await signUp("v")];
    [orgA, orgB] = [await mkOrg(A, "Agency A"), await mkOrg(B, "Agency B")];
    [projA, projB] = [await mkProject(A, orgA), await mkProject(B, orgB)];
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.userId]), pool);
    runA = (await http.post(`/api/projects/${projA}/crawl-runs`).set(as(A, orgA)).send({ maxPages: 50 })).body.id;
    findingA = await withTenant(orgA, async (db) => (await db.query(
      "INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'title-missing',1,'high','/',0.9,12,$3,$3,'{\"title\":\"Missing title\"}') RETURNING id",
      [orgA, projA, runA])).rows[0].id, pool);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("crawl run: created queued, enqueued once, caps clamped", async () => {
    expect(jobs).toContainEqual({ orgId: orgA, runId: runA });
    const run = (await http.get(`/api/crawl-runs/${runA}`).set(as(A, orgA))).body;
    expect(run).toMatchObject({ status: "queued", max_pages: 50, project_id: projA });
    const big = await http.post(`/api/projects/${projA}/crawl-runs`).set(as(A, orgA)).send({ maxPages: 99999999, maxDepth: 99 });
    const r2 = (await http.get(`/api/crawl-runs/${big.body.id}`).set(as(A, orgA))).body;
    expect(r2.max_pages).toBe(2000);
    expect(r2.max_depth).toBe(10);
  });

  it("enqueue failure marks the run failed and returns 503", async () => {
    queue.fail = true;
    const res = await http.post(`/api/projects/${projA}/crawl-runs`).set(as(A, orgA)).send({});
    queue.fail = false;
    expect(res.status).toBe(503);
    const runs = (await http.get(`/api/projects/${projA}/crawl-runs`).set(as(A, orgA))).body;
    expect(runs.some((r: { status: string }) => r.status === "failed")).toBe(true);
  });

  it("findings: list + detail with evidence", async () => {
    const list = (await http.get(`/api/projects/${projA}/findings?state=open`).set(as(A, orgA))).body;
    expect(list.map((f: { id: string }) => f.id)).toEqual([findingA]);
    expect(list[0].title).toBe("Missing title");
    const f = (await http.get(`/api/findings/${findingA}`).set(as(A, orgA))).body;
    expect(f.evidence.title).toBe("Missing title");
    expect((await http.get(`/api/projects/${projA}/findings?state=bogus`).set(as(A, orgA))).status).toBe(400);
  });

  it("action from finding: priority is derived, finding moves to in_action, defaults are flagged", async () => {
    const res = await http.post(`/api/projects/${projA}/actions`).set(as(A, orgA)).send({ title: "Add titles", findingId: findingA, effort: "s" });
    expect(res.status).toBe(201);
    actionA = res.body.id;
    expect(Number.isInteger(res.body.priority_score)).toBe(true);
    const a = (await http.get(`/api/actions/${actionA}`).set(as(A, orgA))).body;
    expect(a.priority_components.defaulted).toEqual(["businessRelevance"]);
    expect(a.priority_components.version).toBe(1);
    expect((await http.get(`/api/findings/${findingA}`).set(as(A, orgA))).body.state).toBe("in_action");
  });

  it("assign: members only, never client viewers or outsiders", async () => {
    expect((await http.post(`/api/actions/${actionA}/assign`).set(as(A, orgA)).send({ userId: B.userId })).status).toBe(400);
    expect((await http.post(`/api/actions/${actionA}/assign`).set(as(A, orgA)).send({ userId: V.userId })).status).toBe(400);
    const ok = await http.post(`/api/actions/${actionA}/assign`).set(as(A, orgA)).send({ userId: A.userId });
    expect(ok.status).toBe(201);
    expect(ok.body.owner_user_id).toBe(A.userId);
  });

  it("request-verification: awaiting_verification + re-crawl queued; second request conflicts; failed enqueue restores status", async () => {
    const before = jobs.length;
    const res = await http.post(`/api/actions/${actionA}/request-verification`).set(as(A, orgA));
    expect(res.status).toBe(201);
    expect(res.body.technicalStatus).toBe("awaiting_verification");
    expect(jobs.length).toBe(before + 1);
    expect(jobs.at(-1)).toEqual({ orgId: orgA, runId: res.body.crawlRunId });
    expect((await http.post(`/api/actions/${actionA}/request-verification`).set(as(A, orgA))).status).toBe(409);

    const second = (await http.post(`/api/projects/${projA}/actions`).set(as(A, orgA)).send({ title: "Another", findingId: findingA })).body.id;
    queue.fail = true;
    expect((await http.post(`/api/actions/${second}/request-verification`).set(as(A, orgA))).status).toBe(503);
    queue.fail = false;
    expect((await http.get(`/api/actions/${second}`).set(as(A, orgA))).body.technical_status).toBe("todo");
  });

  it("request-verification needs a finding to re-check", async () => {
    const id = (await http.post(`/api/projects/${projA}/actions`).set(as(A, orgA)).send({ title: "Manual task" })).body.id;
    expect((await http.post(`/api/actions/${id}/request-verification`).set(as(A, orgA))).status).toBe(409);
  });

  it("validations are readable and empty until the worker writes them", async () => {
    const res = await http.get(`/api/actions/${actionA}/validations`).set(as(A, orgA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("status: only todo/in_progress; viewer 403; other org 409", async () => {
    const id = (await http.post(`/api/projects/${projA}/actions`).set(as(A, orgA)).send({ title: "Status task" })).body.id;
    expect((await http.post(`/api/actions/${id}/status`).set(as(A, orgA)).send({ status: "in_progress" })).body.technical_status).toBe("in_progress");
    expect((await http.post(`/api/actions/${id}/status`).set(as(A, orgA)).send({ status: "verified" })).status).toBe(400);
    expect((await http.post(`/api/actions/${id}/status`).set(as(V, orgA)).send({ status: "todo" })).status).toBe(403);
    expect((await http.post(`/api/actions/${id}/status`).set(as(B, orgB)).send({ status: "todo" })).status).toBe(409);
  });

  it("client_viewer can read but not mutate", async () => {
    expect((await http.get(`/api/projects/${projA}/actions`).set(as(V, orgA))).status).toBe(200);
    expect((await http.post(`/api/projects/${projA}/crawl-runs`).set(as(V, orgA)).send({})).status).toBe(403);
    expect((await http.post(`/api/projects/${projA}/actions`).set(as(V, orgA)).send({ title: "x" })).status).toBe(403);
    expect((await http.post(`/api/actions/${actionA}/assign`).set(as(V, orgA)).send({ userId: A.userId })).status).toBe(403);
    expect((await http.post(`/api/actions/${actionA}/request-verification`).set(as(V, orgA))).status).toBe(403);
  });

  it("org B cannot reach org A data through its own org context (404 / empty)", async () => {
    const hB = as(B, orgB);
    expect((await http.post(`/api/projects/${projA}/crawl-runs`).set(hB).send({})).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/crawl-runs`).set(hB)).body).toEqual([]);
    expect((await http.get(`/api/crawl-runs/${runA}`).set(hB)).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/findings`).set(hB)).body).toEqual([]);
    expect((await http.get(`/api/findings/${findingA}`).set(hB)).status).toBe(404);
    expect((await http.post(`/api/projects/${projA}/actions`).set(hB).send({ title: "x" })).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/actions`).set(hB)).body).toEqual([]);
    expect((await http.get(`/api/actions/${actionA}`).set(hB)).status).toBe(404);
    expect((await http.get(`/api/actions/${actionA}/validations`).set(hB)).status).toBe(404);
    expect((await http.post(`/api/actions/${actionA}/assign`).set(hB).send({ userId: B.userId })).status).toBe(404); // B is a valid member of org B, but the action is invisible to org B
    expect((await http.get(`/api/actions/${actionA}`).set(as(A, orgA))).body.owner_user_id).toBe(A.userId); // unchanged
    expect((await http.post(`/api/actions/${actionA}/request-verification`).set(hB)).status).toBe(404);
    // A's finding cannot be attached to B's action
    expect((await http.post(`/api/projects/${projB}/actions`).set(hB).send({ title: "x", findingId: findingA })).status).toBe(404);
  });

  it("org B user spoofing org A header is rejected on every route", async () => {
    const hX = as(B, orgA);
    for (const [m, p] of [["get", `/api/projects/${projA}/crawl-runs`], ["get", `/api/projects/${projA}/findings`], ["get", `/api/findings/${findingA}`], ["get", `/api/actions/${actionA}`], ["post", `/api/actions/${actionA}/request-verification`]] as const) {
      expect((await http[m](p).set(hX)).status).toBe(403);
    }
  });

  it("bad ids are 400, unauthenticated is 401", async () => {
    expect((await http.get("/api/findings/not-a-uuid").set(as(A, orgA))).status).toBe(400);
    expect((await http.get(`/api/findings/${findingA}`).set("x-org-id", orgA)).status).toBe(401);
  });
});
