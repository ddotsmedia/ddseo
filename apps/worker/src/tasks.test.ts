import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import { runTask } from "./tasks.js";
import { renderTask } from "./render.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

d("worker: generic task runner + render task", () => {
  const pool = new pg.Pool({ connectionString: url });
  let srv: http.Server, base = "", org = "", proj = "";
  beforeAll(async () => {
    srv = http.createServer((_q, s) => { s.writeHead(200, { "content-type": "text/html" }); s.end(`<html lang="en"><body><h1>Hi</h1><p>${"word ".repeat(60)}</p></body></html>`); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    org = await createOrganisation("Task Org", {}, pool);
    proj = await withTenant(org, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'t',$2) RETURNING id", [org, base + "/"])).rows[0].id, pool);
  });
  afterAll(async () => { srv.close(); await pool.end(); });
  const job = (kind: string, params: object) => ({ orgId: org, projectId: proj, kind, params, dedupeKey: "k" });
  const obs = () => withTenant(org, async (db) => (await db.query("SELECT status, value FROM observations WHERE project_id = $1 AND subject_type = 'render_check' ORDER BY observed_at", [proj])).rows, pool);

  it("an unknown task kind fails loudly instead of being dropped", async () => {
    await expect(runTask(job("nope", {}), {}, pool)).rejects.toThrow(/no handler/);
  });
  it("render task stores an ok observation; a blocked or unreachable page stores a failed observation with no value", async () => {
    const h = { render_check: renderTask({ guard: { allowLoopbackForTesting: true } }) };
    expect(await runTask(job("render_check", { url: base + "/p" }), h, pool)).toEqual({ status: "ok" });
    expect(await runTask(job("render_check", { url: "http://127.0.0.1:1/x" }), h, pool)).toEqual({ status: "failed" });
    const rows = await obs();
    expect(rows.map((r) => r.status)).toEqual(["ok", "failed"]);
    expect(rows[0].value.content.rawWords).toBeGreaterThan(50); expect(rows[1].value).toBeNull();
    // without the testing flag the loopback target is refused (SSRF guard), never fetched
    expect(await runTask(job("render_check", { url: base + "/q" }), { render_check: renderTask() }, pool)).toEqual({ status: "failed" });
  }, 90_000);
});
