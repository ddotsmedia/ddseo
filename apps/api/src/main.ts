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
import { sweepMonitors } from "./monitor.js";
import { deliverDue, scanEvents } from "./events.js";
import { sweepCompetitors } from "./competitor.js";
import { sweepSheetExports } from "./integrations.controller.js";
import { schedFlag, sweepScheduledCollection, sweepPsi } from "./sched.js";
import { BullAiQueue, BullRankQueue, BullTaskQueue } from "./queue.js";

const pool = getPool();
// Deleting expired workspaces needs the owner role (observations are append-only for the runtime role). Without DB_OWNER_URL notices still go out but nothing is deleted.
const ownerPool = process.env.DB_OWNER_URL ? new pg.Pool({ connectionString: process.env.DB_OWNER_URL, max: 2 }) : null;
const app = await createApp(pool);
await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? "127.0.0.1");
// DDSEO_SCHEDULERS=off (light mode) disables every background sweep; work then runs only when a user triggers it.
const schedulersOn = (process.env.DDSEO_SCHEDULERS ?? "on").toLowerCase() !== "off";
// The admin panel can also pause the sweeps at runtime (Settings -> schedulers); checked on every tick.
// Per-job flags (DDSEO_SCHED_REMINDERS / _RETENTION / _STALE = on|off) override the global switch for those three sweeps only; unset = follow DDSEO_SCHEDULERS.
const remindersOn = schedFlag("REMINDERS"), retentionOn = schedFlag("RETENTION"), staleOn = schedFlag("STALE");
const sweepsAllowed = async () => (await getSetting(pool, "schedulers_on").catch(() => true)) !== false;
// Licence reminders (day 75, day 88, expiry): idempotent via the outbox, so an hourly sweep is safe.
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendInstantAlerts(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "alerts.failed", err: (e as Error).message }))); }, 3_600_000).unref();
if (remindersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendDueReminders(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "reminders.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Weekly "Your SEO this week" email (Mondays, UTC; per-user opt-out in Settings; deduped per user, project and week).
if (schedulersOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sendWeeklyDigests(pool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "digest.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Expired workspaces: notice 5 days before, deletion 30 days after expiry (see Data retention page). Idempotent.
if (retentionOn) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sweepExpiredWorkspaces(pool, { ownerPool, store: storageFromEnv() }); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "retention.failed", err: (e as Error).message }))); }, 3_600_000).unref();
// Crawls in "running" with no page progress for 10 minutes are marked failed (needs the owner role to see all orgs; otherwise they are failed lazily when a project page is opened).
if (staleOn && ownerPool) setInterval(() => { sweepsAllowed().then(async (ok) => { if (ok) await sweepStaleRuns(ownerPool); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "stale_runs.failed", err: (e as Error).message }))); }, 300_000).unref();
// Plan 2T monitors. Same switches as every sweep above: off in light mode (DDSEO_SCHEDULERS=off) and when the admin pauses schedulers. Caps: 25 projects per tick (MONITOR_TICK_MAX), 3 (free) or 8 key pages per site, 750 ms between pages, competitor watch 10 projects per tick and once a week each.
const tick = (name: string, fn: () => Promise<unknown>) => () => { sweepsAllowed().then(async (ok) => { if (ok) await fn(); }).catch((e) => console.error(JSON.stringify({ level: "warn", msg: `${name}.failed`, err: (e as Error).message }))); };
if (schedulersOn) setInterval(tick("monitor_uptime", () => sweepMonitors(pool, "uptime")), 300_000).unref();
if (schedulersOn) setInterval(tick("monitor_daily", () => sweepMonitors(pool, "daily")), 3_600_000).unref();
if (schedulersOn) setInterval(tick("webhooks", async () => { await scanEvents(pool); await deliverDue(pool); }), 60_000).unref();
if (schedulersOn) setInterval(tick("competitors", () => sweepCompetitors(pool)), 3_600_000).unref();
if (schedulersOn) setInterval(tick("sheets", () => sweepSheetExports(pool)), 3_600_000).unref();
// Scheduled rank + AI collection: inert without DFS_LOGIN/DFS_PASSWORD, only 01:00-06:00 Asia/Dubai, skipped while the 5-min load is above SCHED_MAX_LOAD5 (default 3.0). Independent of DDSEO_SCHEDULERS (DDSEO_SCHED_COLLECT=off disables it); the admin "schedulers" pause still applies.
// Weekly PageSpeed collection: inert without PAGESPEED_API_KEY (same window and load guard).
if (process.env.PAGESPEED_API_KEY) { const psiQ = new BullTaskQueue(); setInterval(tick("scheduled_psi", () => sweepPsi(pool, psiQ)), 1_800_000).unref(); }
if (process.env.DFS_LOGIN && process.env.DFS_PASSWORD) {
  const queues = { rank: new BullRankQueue(), ai: new BullAiQueue() };
  setInterval(tick("scheduled_collect", () => sweepScheduledCollection(pool, queues)), 1_800_000).unref();
}
