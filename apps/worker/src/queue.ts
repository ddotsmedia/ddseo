import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { runCrawlJob, type RunOptions } from "./pipeline.js";
import { collectGoogle, type CollectDeps } from "./collect.js";
import { collectClarity } from "./clarity.js";
import { withTenant } from "@ddseo/db";
import { trackRanks, type RankDeps } from "./rank.js";
import { collectAiAnswers, type AiCollectDeps } from "./ai.js";

export const CRAWL_QUEUE = "ddseo-crawl";
export interface CrawlJobData { orgId: string; runId: string }

export function redisConnection(url = process.env.REDIS_URL ?? "redis://localhost:6379"): ConnectionOptions {
  const u = new URL(url);
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null };
}

/** `name` is overridable so tests can use a private queue (no leftover jobs or foreign workers on the shared name). */
export function crawlQueue(connection = redisConnection(), name = CRAWL_QUEUE) {
  return new Queue<CrawlJobData>(name, {
    connection,
    defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  });
}

/** Idempotent: one job per crawl run (jobId), so double-submits are ignored. */
export async function enqueueCrawl(q: Queue<CrawlJobData>, data: CrawlJobData) {
  return q.add("crawl", data, { jobId: `crawl-${data.runId}` });
}

export function startCrawlWorker(opts: RunOptions = {}, connection = redisConnection(), name = CRAWL_QUEUE) {
  return new Worker<CrawlJobData>(name, async (job) => runCrawlJob(job.data.orgId, job.data.runId, opts), {
    connection,
    concurrency: Number(process.env.CRAWL_JOBS_CONCURRENCY ?? 1),
    lockDuration: 120_000,
  });
}

export const COLLECT_QUEUE = "ddseo-collect";
export interface CollectJobData { orgId: string; connectorId: string }

/** Collects GSC/GA4 data for one connector per job. Idempotent: duplicate rows are skipped by collectGoogle. */
export function startCollectWorker(deps: CollectDeps, connection = redisConnection()) {
  return new Worker<CollectJobData>(COLLECT_QUEUE, async (job) => {
    const provider = (await withTenant(job.data.orgId, (db) => db.query<{ provider: string }>("SELECT provider FROM connectors WHERE id = $1", [job.data.connectorId]), deps.pool)).rows[0]?.provider;
    return provider === "clarity" ? collectClarity(job.data.orgId, job.data.connectorId, { key: deps.key, fetchFn: deps.fetchFn, pool: deps.pool, now: deps.now }) : collectGoogle(job.data.orgId, job.data.connectorId, deps);
  }, {
    connection,
    concurrency: Number(process.env.COLLECT_JOBS_CONCURRENCY ?? 1),
    lockDuration: 120_000,
  });
}

export const RANK_QUEUE = "ddseo-rank";
export interface RankJobData { orgId: string; projectId: string; setId?: string; engine?: string; due?: "daily" | "weekly" }

/** Rank tracking for one project per job (DataForSEO). Spend is capped per run by deps.maxUsd. */
export function startRankWorker(deps: RankDeps, connection = redisConnection()) {
  return new Worker<RankJobData>(RANK_QUEUE, async (job) => trackRanks(job.data.orgId, job.data.projectId, deps, { setId: job.data.setId, engine: job.data.engine, due: job.data.due }), { connection, concurrency: 1, lockDuration: 300_000 });
}

export const AI_QUEUE = "ddseo-ai";
export interface AiJobData { orgId: string; cohortId: string }

/** AI answer collection for one cohort per job (DataForSEO LLM Scraper / Responses), budget-reserved. */
export function startAiWorker(deps: AiCollectDeps, connection = redisConnection()) {
  return new Worker<AiJobData>(AI_QUEUE, async (job) => collectAiAnswers(job.data.orgId, job.data.cohortId, deps), { connection, concurrency: 1, lockDuration: 600_000 });
}
