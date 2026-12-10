import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import { GOOGLE_SCOPES, sealTokens, type MapsRank, type ProviderResult } from "@ddseo/providers";
import { gbpSyncTask, localGridTask } from "./local.js";
import { runTask } from "./tasks.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const KEY = Buffer.alloc(32, 3);

d("worker: local grid and Business Profile tasks (fixtures)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let org = "", proj = "", conn = "";
  beforeAll(async () => {
    org = await createOrganisation("Local W", {}, pool);
    proj = await withTenant(org, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'l','https://lw.test/') RETURNING id", [org])).rows[0].id, pool);
    await withTenant(org, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,5)", [org, new Date().toISOString().slice(0, 7) + "-01"]), pool);
    conn = await withTenant(org, async (db) => {
      const id = (await db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'google',$3,'connected') RETURNING id", [org, proj, [GOOGLE_SCOPES.business]])).rows[0].id as string;
      await db.query("UPDATE connectors SET token_ciphertext = $2 WHERE id = $1", [id, sealTokens({ accessToken: "ya29", refreshToken: null, expiresAt: "2999-01-01T00:00:00Z", scopes: [GOOGLE_SCOPES.business] }, KEY, id)]);
      return id;
    }, pool);
  });
  afterAll(async () => { await pool.end(); });
  const obs = (type: string) => withTenant(org, async (db) => (await db.query("SELECT subject_id, status, value FROM observations WHERE project_id = $1 AND subject_type = $2 ORDER BY subject_id", [proj, type])).rows, pool);
  const res = (rank: number | null, status: ProviderResult<MapsRank>["status"] = "ok", cost = 0.004): ProviderResult<MapsRank> => ({ data: status === "ok" ? { rank, resultsSeen: 20 } : null, status, infoClass: "observed", source: "dataforseo", endpoint: "maps_serp", method: "provider_serp", methodology: "m", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: null });

  it("grid: reproducible points, each stored; a failed point carries no value; cost settled once", async () => {
    let n = 0; const seen: [number, number][] = [];
    const maps = async (q: { lat: number; lng: number }) => { seen.push([q.lat, q.lng]); n++; return n === 5 ? res(null, "failed", 0) : res(n === 1 ? 1 : n === 2 ? null : 7); };
    const job = { orgId: org, projectId: proj, kind: "local_grid", dedupeKey: "k", params: { runId: "run-" + Math.random().toString(36).slice(2), keyword: "dentist", lat: 25.2, lng: 55.27, size: 3, spacingKm: 2, businessName: "Acme" } };
    expect(await runTask(job, { local_grid: localGridTask({ maps, pool }) }, pool)).toMatchObject({ status: "done", measured: 8, points: 9 });
    expect(new Set(seen.map((s) => s.join(","))).size).toBe(9);
    const pts = await obs("local_grid_point");
    expect(pts).toHaveLength(9);
    expect(pts.find((x) => x.value === null)).toMatchObject({ status: "failed" });                       // the failed point is unknown, not "not found"
    expect(pts.filter((x) => x.status === "ok" && x.value.rank === null)).toHaveLength(1);              // a real "not found"
    expect((await obs("local_grid_run"))[0].value).toMatchObject({ keyword: "dentist", size: 3, points: 9 });
    expect((await withTenant(org, (db) => db.query("SELECT count(*)::int n, sum(cost_usd)::float s FROM usage_ledger WHERE unit = 'maps_serp'"), pool)).rows[0]).toMatchObject({ n: 1, s: 0.032 });
  });

  it("grid: with no budget nothing is spent or measured", async () => {
    const org2 = await createOrganisation("Local W2", {}, pool);
    const p2 = await withTenant(org2, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'l','https://lw2.test/') RETURNING id", [org2])).rows[0].id, pool);
    let calls = 0;
    const r = await runTask({ orgId: org2, projectId: p2, kind: "local_grid", dedupeKey: "k", params: { runId: "r2-" + Math.random().toString(36).slice(2), keyword: "k", lat: 1, lng: 1, size: 3, spacingKm: 1, businessName: "x" } }, { local_grid: localGridTask({ maps: async () => { calls++; return res(1); }, pool }) }, pool);
    expect(r).toMatchObject({ status: "budget_exceeded" }); expect(calls).toBe(0);
  });

  it("Business Profile: stores the listing and review summary; a 403 stores 'unavailable' with the reason kept out of the value", async () => {
    const f = (async (u: string) => new Response(JSON.stringify(u.includes("reviews") ? { averageRating: 4.5, totalReviewCount: 60 } : { locations: [{ name: "locations/555666", title: "Acme", categories: { primaryCategory: { displayName: "Dentist" } } }] }))) as unknown as typeof fetch;
    const cfg = { clientId: "c", clientSecret: "s", redirectUri: "r" };
    const job = (accountId: string) => ({ orgId: org, projectId: proj, kind: "gbp_sync", dedupeKey: "k", params: { connectorId: conn, accountId } });
    expect(await runTask(job("123456"), { gbp_sync: gbpSyncTask({ cfg, key: KEY, pool, fetchFn: f }) }, pool)).toMatchObject({ status: "ok" });
    expect((await obs("gbp_listing"))[0]).toMatchObject({ subject_id: "555666", status: "ok", value: { name: "Acme", categories: ["Dentist"] } });
    expect((await obs("review_summary"))[0].value).toMatchObject({ platform: "google (business profile)", rating: 4.5, count: 60 });
    expect(await runTask(job("654321"), { gbp_sync: gbpSyncTask({ cfg, key: KEY, pool, fetchFn: (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch }) }, pool)).toEqual({ status: "forbidden" });
    expect((await obs("gbp_listing")).find((x) => x.subject_id === "654321")).toMatchObject({ status: "unavailable", value: null });
  });
});
