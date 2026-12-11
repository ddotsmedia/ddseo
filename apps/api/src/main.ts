import pg from "pg";
import { getPool } from "@ddseo/db";
import { createApp } from "./app.js";
import { storageFromEnv } from "./work.controller.js";
import { sendDueReminders } from "./reminders.js";
import { sendInstantAlerts } from "./alerts.js";
import { sendWeeklyDigests } from "./digest.js";
import { sweepExpiredWorkspaces } from "./retention.js";
import { sweepStaleRuns } from "./stale.js";
import { getSetting } from "./admin.service.js";

const pool = getPool();
// Deleting expired workspaces needs the owner role (observations are append-only for the runtime role). Without DB_OWNER_URL notices still go out but nothing is deleted.
const ownerPool = process.env.DB_OWNER_URL ? new pg.Pool({ connectionString: process.env.DB_OWNER_URL, max: 2 }) : null;
const app = await createApp(pool);
await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? "127.0.0.1");
// DDSEO_SCHEDULERS=off (light mode) disables every background sweep; work then runs only when a user triggers it.
const schedulersOn = (process.env.DDSEO_SCHEDULERS ?? "on").toLowerCase() !== "off";
// The admin panel can also pause the sweeps at runtime (Settings -> schedulers); checked on every tick.
const sweepsAllowed = async () => (await getSetting(pool, "schedulers_on").catch(() => true)) !== false;
// Licence reminders (day 75, day 88, expiry): idempotent via the outbox, so an hourly sweep is safe.
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendInstantAlerts(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "alerts.failed", err: (e as Error).message }))); }, 3_600_000).unref();
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendDueReminders(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "reminders.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Weekly "Your SEO this week" email (Mondays, UTC; per-user opt-out in Settings; deduped per user, project and week).
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendWeeklyDigests(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "digest.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Expired workspaces: notice 5 days before, deletion 30 days after expiry (see Data retention page). Idempotent.
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sweepExpiredWorkspaces(pool, { ownerPool, store: storageFromEnv() }); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "retention.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Crawls in "running" with no page progress for 10 minutes are marked failed (needs the owner role to see all orgs; otherwise they are failed lazily when a project page is opened).
if (schedulersOn && ownerPool) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sweepStaleRuns(ownerPool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "stale_runs.failed", err: (e as Error).message }))); }, 300_000).unref();
