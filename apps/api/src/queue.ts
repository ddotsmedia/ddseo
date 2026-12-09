import { Queue } from "bullmq";
import type { OnApplicationShutdown } from "@nestjs/common";

export const CRAWL_QUEUE = Symbol("CRAWL_QUEUE");
export interface CrawlJobData { orgId: string; runId: string }
export interface CrawlQueue { enqueue(data: CrawlJobData): Promise<void> }

/** Same queue name and idempotent jobId as apps/worker/src/queue.ts (the worker contract). */
export class BullCrawlQueue implements CrawlQueue, OnApplicationShutdown {
  private readonly q: Queue<CrawlJobData>;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379") {
    const u = new URL(url);
    this.q = new Queue<CrawlJobData>("ddseo-crawl", {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    });
  }
  async enqueue(data: CrawlJobData): Promise<void> {
    await this.q.add("crawl", data, { jobId: `crawl-${data.runId}` });
  }
  async onApplicationShutdown(): Promise<void> {
    await this.q.close();
  }
}
