import { startTaskWorker } from "./tasks.js";
import { renderTask } from "./render.js";
import { merchantTask } from "./merchant.js";
import { gbpSyncTask, localGridTask } from "./local.js";
import { mapsRank } from "@ddseo/providers";
import { startAiWorker, startCollectWorker, startCrawlWorker, startRankWorker } from "./queue.js";
import { DataForSeoAi, DataForSeoSerp } from "@ddseo/providers";
import { storageFromEnv } from "./config.js";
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
const { DFS_LOGIN, DFS_PASSWORD } = process.env;
const ranker = DFS_LOGIN && DFS_PASSWORD ? startRankWorker({ serp: new DataForSeoSerp({ login: DFS_LOGIN, password: DFS_PASSWORD }), storage: storageFromEnv(), maxUsd: Number(process.env.RANK_MAX_USD_PER_RUN ?? 1), useBudget: process.env.USE_BUDGET !== "0" }) : null;
if (!ranker) console.warn(JSON.stringify({ level: "warn", msg: "rank.disabled", reason: "DFS_LOGIN/DFS_PASSWORD not set" }));
ranker?.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "rank.failed", job: job?.id, err: e.message })));
const aiWorker = DFS_LOGIN && DFS_PASSWORD ? startAiWorker({ provider: new DataForSeoAi({ login: DFS_LOGIN, password: DFS_PASSWORD }), surfaces: [{ surface: "chatgpt", method: "ai_interface" }, { surface: "perplexity", method: "ai_interface" }], maxUsd: Number(process.env.AI_MAX_USD_PER_RUN ?? 1), useBudget: process.env.USE_BUDGET !== "0" }) : null;
aiWorker?.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "ai.failed", job: job?.id, err: e.message })));
const taskWorker = startTaskWorker({ render_check: renderTask(), ...(googleCfg && process.env.TOKEN_ENC_KEY ? { merchant_sync: merchantTask({ cfg: googleCfg, key: encKeyFromEnv() }), gbp_sync: gbpSyncTask({ cfg: googleCfg, key: encKeyFromEnv() }) } : {}), ...(DFS_LOGIN && DFS_PASSWORD ? { local_grid: localGridTask({ maps: (q, m) => mapsRank({ login: DFS_LOGIN, password: DFS_PASSWORD }, q, m) }) } : {}) });
taskWorker.on("failed", (job, e) => console.error(JSON.stringify({ level: "error", msg: "task.failed", job: job?.id, err: e.message })));
console.log(JSON.stringify({ level: "info", msg: "worker.started", role, collect: !!collector, rank: !!ranker }));

const shutdown = async () => { await worker.close(); await collector?.close(); await ranker?.close(); await aiWorker?.close(); await taskWorker.close(); await closePool(); process.exit(0); };
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
