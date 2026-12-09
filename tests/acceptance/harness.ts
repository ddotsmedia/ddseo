import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { describe } from "vitest";
import { createApp } from "../../apps/api/src/app.js";

export const url = process.env.DATABASE_URL;
/** Gates need a database; without DATABASE_URL they are skipped (and reported as skipped, not green). */
export const gate = url ? describe : describe.skip;
export const ORIGIN = "http://localhost:3010";
export const PASSWORD = "correct-horse-battery";
export type User = { cookie: string; userId: string; email: string };

export async function boot(extra: { rankQueue?: { enqueue(j: unknown): Promise<void> } } = {}) {
  const pool = new pg.Pool({ connectionString: url });
  const jobs: { orgId: string; runId: string }[] = [];
  const noQ = { async enqueue() {} };
  const app = await createApp(pool, { queue: { async enqueue(j) { jobs.push(j); } }, collectQueue: noQ, rankQueue: noQ, aiQueue: noQ, ...extra } as never);
  await app.init();
  const http = request(app.getHttpServer());
  const signUp = async (label: string): Promise<User> => {
    const email = `${label}-${randomUUID()}@acc.test`;
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email, password: PASSWORD, name: label });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id, email };
  };
  const as = (u: User, org?: string) => ({ Cookie: u.cookie, Origin: ORIGIN, ...(org ? { "x-org-id": org } : {}) });
  const mkOrg = async (u: User, name: string) => (await http.post("/api/orgs").set(as(u)).send({ name })).body.id as string;
  const mkProject = async (u: User, org: string, rootUrl: string, name = "site") => (await http.post("/api/projects").set(as(u, org)).send({ name, rootUrl })).body.id as string;
  return { pool, app, http, jobs, signUp, as, mkOrg, mkProject, close: async () => { await app.close(); await pool.end(); } };
}
export type Harness = Awaited<ReturnType<typeof boot>>;

/** Queues a crawl through the API and runs it in-process against a loopback fixture (worker code path, SSRF guard test flag only here). */
export async function crawlThroughApi(h: Harness, u: User, org: string, project: string, evidenceDir: string, maxPages = 40) {
  const { FilesystemStorage } = await import("@ddseo/shared");
  const { runCrawlJob } = await import("../../apps/worker/src/pipeline.js");
  process.env.EVIDENCE_DIR = evidenceDir;
  const run = (await h.http.post(`/api/projects/${project}/crawl-runs`).set(h.as(u, org)).send({ maxPages })).body.id as string;
  const out = await runCrawlJob(org, run, { guard: { allowLoopbackForTesting: true }, perHostIntervalMs: 0, pool: h.pool, storage: new FilesystemStorage(evidenceDir) });
  return { run, out };
}
