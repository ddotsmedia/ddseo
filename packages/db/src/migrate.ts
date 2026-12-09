import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import pg from "pg";
import { realpathSync } from "node:fs";

/** Applies migrations/*.sql in order as the owner role. Additive only; each file runs once. */
export async function migrate(url = process.env.DB_OWNER_URL): Promise<string[]> {
  if (!url) throw new Error("DB_OWNER_URL not set");
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    await client.query("SELECT pg_advisory_lock(424242)");
    const done = new Set((await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const f of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      await client.query("BEGIN");
      await client.query(await readFile(join(dir, f), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
      await client.query("COMMIT");
      applied.push(f);
    }
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.query("SELECT pg_advisory_unlock(424242)").catch(() => {});
    await client.end();
  }
  return applied;
}

const isMain = (() => { try { return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  migrate().then((a) => { console.log(a.length ? `applied: ${a.join(", ")}` : "up to date"); }).catch((e) => { console.error(e); process.exit(1); });
}
