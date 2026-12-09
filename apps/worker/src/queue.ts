import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { runCrawlJob, type RunOptions } from "./pipeline.js";

export const CRAWL_QUEUE = "ddseo-crawl";
export interface CrawlJobData { orgId: string; runId: string }

export function redisConnection(url = process.env.REDIS_URL ?? "redis://localhost:6379"): ConnectionOptions {
  const u = new URL(url);
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null };
}

export function crawlQueue(connection = redisConnection()) {
  return new Queue<CrawlJobData>(CRAWL_QUEUE, {
    connection,
    defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  });
}

/** Idempotent: one job per crawl run (jobId), so double-submits are ignored. */
export async function enqueueCrawl(q: Queue<CrawlJobData>, data: CrawlJobData) {
  return q.add("crawl", data, { jobId: `crawl-${data.runId}` });
}

export function startCrawlWorker(opts: RunOptions = {}, connection = redisConnection()) {
  return new Worker<CrawlJobData>(CRAWL_QUEUE, async (job) => runCrawlJob(job.data.orgId, job.data.runId, opts), {
    connection,
    concurrency: Number(process.env.CRAWL_JOBS_CONCURRENCY ?? 1),
    lockDuration: 120_000,
  });
}
