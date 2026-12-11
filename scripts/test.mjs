// pnpm test — runs every package's tests against the separate ddseo_test database (never the dev database).
import { spawnSync } from "node:child_process";
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...o });
const C = "ddseo-dev-postgres-1";
const psql = (db, sql) => spawnSync("docker", ["exec", C, "psql", "-U", "postgres", "-d", db, "-Atc", sql], { encoding: "utf8", shell: false });
const up = psql("postgres", "select 1");
if (up.status !== 0) { console.error("test: the dev Postgres container is not running (docker compose -p ddseo-dev -f infra/compose/docker-compose.dev.yml up -d)"); process.exit(1); }
if (psql("postgres", "select 1 from pg_database where datname='ddseo_test'").stdout.trim() !== "1") {
  if (psql("postgres", "CREATE DATABASE ddseo_test OWNER ddseo_owner").status !== 0) { console.error("test: could not create ddseo_test"); process.exit(1); }
  console.log("test: created database ddseo_test");
}
psql("ddseo_test", "CREATE EXTENSION IF NOT EXISTS pgcrypto");
// Each test package gets its own Redis db (api 1, worker 2, acceptance 3) so queues never mix. Clear only these test dbs (leftover queue jobs from earlier runs make the BullMQ tests flaky). Never db 0.
for (const n of ["1", "2", "3"]) spawnSync("docker", ["exec", "ddseo-dev-redis-1", "redis-cli", "-n", n, "FLUSHDB"], { encoding: "utf8", shell: false });
const env = { ...process.env,
  DATABASE_URL: "postgres://ddseo_app:devapp@localhost:5440/ddseo_test",
  DB_OWNER_URL: "postgres://ddseo_owner:devowner@localhost:5440/ddseo_test",
  REDIS_URL: "redis://localhost:6390/1"   /* separate Redis db so the dev worker never takes test jobs */, TEST_DB_NAME: "ddseo_test" };
for (const a of [["exec", "turbo", "run", "build", "--filter=@ddseo/*", "--filter=!@ddseo/web"], ["db:migrate"]]) if (sh("pnpm", a, { env }).status !== 0) process.exit(1);
if (sh("node", ["--test", "infra/scripts/image-gate.test.mjs", "infra/scripts/load-gate.test.mjs", "infra/scripts/site-compare.test.mjs", "scripts/guard.test.mjs"]).status !== 0) process.exit(1);   // image size gate logic
process.exit(sh("pnpm", ["exec", "turbo", "run", "test", "--force", "--concurrency=1", ...process.argv.slice(2)], { env }).status ?? 1);
