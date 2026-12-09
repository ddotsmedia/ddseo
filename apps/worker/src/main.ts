import { startCrawlWorker } from "./queue.js";
import { closePool } from "@ddseo/db";
import { runOptionsFromEnv } from "./config.js";

const role = process.argv.find((a) => a.startsWith("--role="))?.split("=")[1] ?? "worker";
if (role !== "worker") { console.error(`role ${role} not implemented yet`); process.exit(1); }

const worker = startCrawlWorker(runOptionsFromEnv());
worker.on("completed", (job, r) => console.log(JSON.stringify({ level: "info", msg: "crawl.completed", job: job.id, ...r })));
worker.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "crawl.failed", job: job?.id, err: e.message })));
console.log(JSON.stringify({ level: "info", msg: "worker.started", role }));

const shutdown = async () => { await worker.close(); await closePool(); process.exit(0); };
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
