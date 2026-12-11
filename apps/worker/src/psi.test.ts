import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import { runTask } from "./tasks.js";
import { psiTask } from "./psi.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const fixture = { lighthouseResult: { requestedUrl: "https://x.test/", audits: { "largest-contentful-paint": { numericValue: 5200 }, "cumulative-layout-shift": { numericValue: 0.3 }, "unused-javascript": { details: { overallSavingsMs: 800, overallSavingsBytes: 90000 } } } } };

d("worker: psi_collect task (injected provider, inert without key)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let org = "", proj = "";
  beforeAll(async () => {
    org = await createOrganisation("Psi Org", {}, pool);
    proj = await withTenant(org, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'t','https://psi.test/') RETURNING id", [org])).rows[0].id, pool);
  });
  afterAll(async () => { await pool.end(); });
  const job = { orgId: org, projectId: "", kind: "psi_collect", params: {}, dedupeKey: "k" };
  const obs = () => withTenant(org, async (db) => (await db.query("SELECT status, value, source FROM observations WHERE project_id = $1 AND subject_type = 'psi_page' ORDER BY observed_at", [proj])).rows, pool);

  it("without a key nothing is stored", async () => {
    const saved = process.env.PAGESPEED_API_KEY; delete process.env.PAGESPEED_API_KEY;
    expect(await runTask({ ...job, orgId: org, projectId: proj }, { psi_collect: psiTask() }, pool)).toEqual({ status: "needs_key" });
    if (saved) process.env.PAGESPEED_API_KEY = saved;
    expect(await obs()).toHaveLength(0);
  });
  it("stores ok observations from the injected provider; a failed call is 'unavailable' with no value (never zero)", async () => {
    let n = 0;
    const r = await runTask({ ...job, orgId: org, projectId: proj }, { psi_collect: psiTask({ apiKey: "k", fetchPsi: async () => (n++ === 0 ? fixture : null) }) }, pool);
    expect(r).toMatchObject({ status: "ok", ok: 1, failed: 0 });
    const rows = await obs();
    expect(rows[0]).toMatchObject({ status: "ok", source: "pagespeed" });
    expect(rows[0].value).toMatchObject({ url: "https://psi.test/", lcpMs: 5200, cls: 0.3, inpMs: null });
    await runTask({ ...job, orgId: org, projectId: proj }, { psi_collect: psiTask({ apiKey: "k", fetchPsi: async () => null }) }, pool);
    expect((await obs()).at(-1)).toMatchObject({ status: "unavailable", value: null });
  });
});
