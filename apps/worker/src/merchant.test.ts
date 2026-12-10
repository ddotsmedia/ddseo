import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import { GOOGLE_SCOPES, sealTokens } from "@ddseo/providers";
import { merchantTask } from "./merchant.js";
import { runTask } from "./tasks.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const KEY = Buffer.alloc(32, 9);

d("worker: merchant sync task (fixtures)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let org = "", proj = "", conn = "";
  beforeAll(async () => {
    org = await createOrganisation("Merch W", {}, pool);
    proj = await withTenant(org, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'m','https://mw.test/') RETURNING id", [org])).rows[0].id, pool);
    conn = await withTenant(org, async (db) => {
      const id = (await db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'google',$3,'connected') RETURNING id", [org, proj, [GOOGLE_SCOPES.merchant]])).rows[0].id as string;
      await db.query("UPDATE connectors SET token_ciphertext = $2 WHERE id = $1", [id, sealTokens({ accessToken: "ya29.x", refreshToken: null, expiresAt: "2999-01-01T00:00:00Z", scopes: [GOOGLE_SCOPES.merchant] }, KEY, id)]);
      return id;
    }, pool);
  });
  afterAll(async () => { await pool.end(); });
  const job = (merchantId: string) => ({ orgId: org, projectId: proj, kind: "merchant_sync", params: { connectorId: conn, merchantId }, dedupeKey: "k" });
  const rows = () => withTenant(org, async (db) => (await db.query("SELECT status, value FROM observations WHERE project_id = $1 AND subject_type = 'merchant_status' ORDER BY observed_at", [proj])).rows, pool);
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });

  it("stores issues on success; a 403 stores 'unavailable' and a 500 stores 'failed', both with no value", async () => {
    const ok = (async () => json({ products: [{ offerId: "a", productStatus: { itemLevelIssues: [{ code: "x", severity: "error", description: "bad" }], destinationStatuses: [] } }] })) as unknown as typeof fetch;
    expect(await runTask(job("111111"), { merchant_sync: merchantTask({ cfg: { clientId: "c", clientSecret: "s", redirectUri: "r" }, key: KEY, pool, fetchFn: ok }) }, pool)).toMatchObject({ status: "ok", products: 1 });
    const mk = (status: number) => merchantTask({ cfg: { clientId: "c", clientSecret: "s", redirectUri: "r" }, key: KEY, pool, fetchFn: (async () => json({}, status)) as unknown as typeof fetch });
    expect(await runTask(job("222222"), { merchant_sync: mk(403) }, pool)).toEqual({ status: "forbidden" });
    expect(await runTask(job("333333"), { merchant_sync: mk(500) }, pool)).toEqual({ status: "unavailable" });
    const r = await rows();
    expect(r.map((x) => x.status)).toEqual(["ok", "unavailable", "failed"]);
    expect(r[0].value.issues[0]).toMatchObject({ offerId: "a", severity: "error" }); expect(r[1].value).toBeNull(); expect(r[2].value).toBeNull();
  });
});
