import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { withTenant, createOrganisation } from "./client.js";

// Acceptance gate "Access isolation" (blueprint §12): negative cross-tenant tests.
const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

d("tenant isolation (RLS, runtime role)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let orgA: string, orgB: string, projA: string, runA: string;

  beforeAll(async () => {
    orgA = await createOrganisation("Agency A", {}, pool);
    orgB = await createOrganisation("Agency B", {}, pool);
    projA = await withTenant(orgA, async (db) =>
      (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'A site','https://a.test/') RETURNING id", [orgA])).rows[0].id, pool);
    runA = await withTenant(orgA, async (db) =>
      (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth) VALUES ($1,$2,'1',10,2) RETURNING id", [orgA, projA])).rows[0].id, pool);
    await withTenant(orgA, (db) => db.query(
      "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'url','https://a.test/','observed','ddseo-crawler','crawl_http',now(),'ok','200')", [orgA, projA]), pool);
  });
  afterAll(() => pool.end());

  it("runtime role is not superuser and cannot bypass RLS", async () => {
    const { rows } = await pool.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user");
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("no tenant context = no rows", async () => {
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM projects");
    expect(rows[0].n).toBe(0);
  });

  it("org B cannot read org A projects, runs, observations or the org itself", async () => {
    await withTenant(orgB, async (db) => {
      for (const t of ["projects", "crawl_runs", "observations"]) {
        expect((await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
      }
      expect((await db.query("SELECT count(*)::int AS n FROM organisations WHERE id = $1", [orgA])).rows[0].n).toBe(0);
    }, pool);
  });

  it("org B cannot write rows tagged with org A", async () => {
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'x','https://x/')", [orgA]), pool))
      .rejects.toThrow(/row-level security/);
  });

  it("org B cannot update or delete org A rows (0 rows affected)", async () => {
    const r = await withTenant(orgB, async (db) => {
      const u = await db.query("UPDATE projects SET name = 'pwned' WHERE id = $1", [projA]);
      const del = await db.query("DELETE FROM crawl_runs WHERE id = $1", [runA]);
      return [u.rowCount, del.rowCount];
    }, pool);
    expect(r).toEqual([0, 0]);
  });

  it("org B cannot attach a child row to org A's project via foreign key", async () => {
    await expect(withTenant(orgB, (db) => db.query(
      "INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth) VALUES ($1,$2,'1',1,1)", [orgB, projA]), pool))
      .rejects.toThrow();
  });

  it("observations are append-only for the app role", async () => {
    await expect(withTenant(orgA, (db) => db.query("UPDATE observations SET status = 'failed', value = NULL"), pool)).rejects.toThrow(/permission denied/);
  });

  it("a failed observation cannot carry a value", async () => {
    await expect(withTenant(orgA, (db) => db.query(
      "INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, status, value) VALUES ($1,$2,'url','u','observed','s','crawl_http',now(),'failed','0')", [orgA, projA]), pool))
      .rejects.toThrow(/check constraint/);
  });

  it("app role cannot alter the provider registry", async () => {
    await expect(pool.query("UPDATE provider_contracts SET allowed_outputs = '{api}'")).rejects.toThrow(/permission denied/);
  });
});
