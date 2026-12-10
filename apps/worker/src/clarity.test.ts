import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import { sealTokens } from "@ddseo/providers";
import { collectClarity } from "./clarity.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const KEY = Buffer.alloc(32, 7);
const FIXTURE = [
  { metricName: "Traffic", information: [{ Url: "https://w.test/", totalSessionCount: "10" }] },
  { metricName: "RageClickCount", information: [{ Url: "https://w.test/", sessionsWithMetricPercentage: 8 }] },
];

d("worker: Clarity collection (fixtures)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let org: string, proj: string, conn: string;
  const mkConn = async (token: string) => withTenant(org, async (db) => {
    const id = (await db.query("INSERT INTO connectors (org_id, project_id, provider, status) VALUES ($1,$2,'clarity','connected') RETURNING id", [org, proj])).rows[0].id as string;
    await db.query("UPDATE connectors SET token_ciphertext = $2 WHERE id = $1", [id, sealTokens({ accessToken: token, refreshToken: null, expiresAt: "2999-01-01T00:00:00Z", scopes: [] }, KEY, id)]);
    return id;
  }, pool);
  const obs = (subject: string) => withTenant(org, async (db) => (await db.query("SELECT status, value FROM observations WHERE project_id = $1 AND subject_type = $2 ORDER BY observed_at", [proj, subject])).rows, pool);

  beforeAll(async () => {
    org = await createOrganisation("Clarity W", {}, pool);
    proj = await withTenant(org, async (db) => (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'w','https://w.test/') RETURNING id", [org])).rows[0].id, pool);
    conn = await mkConn("tok-ok");
  });
  afterAll(async () => { await pool.end(); });

  it("stores one observation per page, idempotently, and marks the connector ok", async () => {
    const fetchFn = (async () => new Response(JSON.stringify(FIXTURE))) as unknown as typeof fetch;
    const r1 = await collectClarity(org, conn, { key: KEY, fetchFn, pool });
    expect(r1).toMatchObject({ status: "ok", observations: 1 });
    const r2 = await collectClarity(org, conn, { key: KEY, fetchFn, pool });
    expect(r2.observations).toBe(0);                                              // same day, same rows: not inserted twice
    const rows = await obs("clarity_page");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ok", value: { rageClickPct: 8, deadClickPct: null, sessions: 10, window_days: 3 } });
    expect((await withTenant(org, (db) => db.query("SELECT status, last_ok_at FROM connectors WHERE id = $1", [conn]), pool)).rows[0].last_ok_at).not.toBeNull();
  });

  it("a rejected token needs reauth and records unavailable, never zeros; rate limits keep the connector", async () => {
    const bad = await mkConn("tok-bad");
    const r = await collectClarity(org, bad, { key: KEY, fetchFn: (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch, pool });
    expect(r.status).toBe("needs_reauth");
    expect((await withTenant(org, (db) => db.query("SELECT status FROM connectors WHERE id = $1", [bad]), pool)).rows[0].status).toBe("needs_reauth");
    const lim = await mkConn("tok-lim");
    const r2 = await collectClarity(org, lim, { key: KEY, fetchFn: (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch, pool });
    expect(r2.status).toBe("unavailable");
    expect((await withTenant(org, (db) => db.query("SELECT status FROM connectors WHERE id = $1", [lim]), pool)).rows[0].status).toBe("connected");
    const un = await obs("clarity_project");
    expect(un.length).toBeGreaterThan(0);
    for (const u of un) { expect(u.status).toBe("unavailable"); expect(u.value).toBeNull(); }
  });
});
