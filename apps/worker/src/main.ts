import { startCollectWorker, startCrawlWorker } from "./queue.js";
import { googleConfigFromEnv } from "@ddseo/providers";
import { encKeyFromEnv } from "@ddseo/shared";
import { closePool } from "@ddseo/db";
import { runOptionsFromEnv } from "./config.js";

const role = process.argv.find((a) => a.startsWith("--role="))?.split("=")[1] ?? "worker";
if (role !== "worker") { console.error(`role ${role} not implemented yet`); process.exit(1); }

const worker = startCrawlWorker(runOptionsFromEnv());
worker.on("completed", (job, r) => console.log(JSON.stringify({ level: "info", msg: "crawl.completed", job: job.id, ...r })));
worker.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "crawl.failed", job: job?.id, err: e.message })));
const googleCfg = googleConfigFromEnv();
const collector = googleCfg && process.env.TOKEN_ENC_KEY ? startCollectWorker({ cfg: googleCfg, key: encKeyFromEnv() }) : null;
if (!collector) console.warn(JSON.stringify({ level: "warn", msg: "collect.disabled", reason: "GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI or TOKEN_ENC_KEY not set" }));
collector?.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "collect.failed", job: job?.id, err: e.message })));
console.log(JSON.stringify({ level: "info", msg: "worker.started", role, collect: !!collector }));

const shutdown = async () => { await worker.close(); await collector?.close(); await closePool(); process.exit(0); };
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
