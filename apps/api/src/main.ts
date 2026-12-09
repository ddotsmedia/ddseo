import { getPool } from "@ddseo/db";
import { createApp } from "./app.js";
import { sendDueReminders } from "./reminders.js";

const pool = getPool();
const app = await createApp(pool);
await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? "127.0.0.1");
// Licence reminders (day 75, day 88, expiry): idempotent via the outbox, so an hourly sweep is safe.
setInterval(() => { sendDueReminders(pool).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "reminders.failed", err: (e as Error).message }))); }, 3_600_000).unref();
