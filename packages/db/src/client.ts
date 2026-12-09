import pg from "pg";

export type Db = pg.PoolClient;
let pool: pg.Pool | undefined;

export function getPool(url = process.env.DATABASE_URL): pg.Pool {
  if (!url) throw new Error("DATABASE_URL not set");
  pool ??= new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10) });
  return pool;
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every tenant query runs inside this: RLS sees app.org_id for this transaction only. */
export async function withTenant<T>(orgId: string, fn: (db: Db) => Promise<T>, p: pg.Pool = getPool()): Promise<T> {
  if (!UUID.test(orgId)) throw new Error("invalid org id");
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Creates an organisation using the runtime role (policy requires app.org_id = new id). */
export async function createOrganisation(name: string, opts: { isDemo?: boolean } = {}, p: pg.Pool = getPool()): Promise<string> {
  const { rows } = await p.query<{ id: string }>("SELECT gen_random_uuid() AS id");
  const id = rows[0]!.id;
  await withTenant(id, (db) => db.query("INSERT INTO organisations (id, name, is_demo) VALUES ($1, $2, $3)", [id, name, opts.isDemo ?? false]), p);
  return id;
}
