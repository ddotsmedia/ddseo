import { Queue } from "bullmq";
import type { OnApplicationShutdown } from "@nestjs/common";

export const CRAWL_QUEUE = Symbol("CRAWL_QUEUE");
export const COLLECT_QUEUE = Symbol("COLLECT_QUEUE");
export interface CollectJobData { orgId: string; connectorId: string }
export interface CollectQueue { enqueue(data: CollectJobData): Promise<void> }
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

/** Same queue name as apps/worker/src/queue.ts. One job per connector per UTC day, so double-clicks are ignored. */
export class BullCollectQueue implements CollectQueue, OnApplicationShutdown {
  private readonly q: Queue<CollectJobData>;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379") {
    const u = new URL(url);
    this.q = new Queue<CollectJobData>("ddseo-collect", {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    });
  }
  async enqueue(data: CollectJobData): Promise<void> {
    await this.q.add("collect", data, { jobId: `collect-${data.connectorId}-${new Date().toISOString().slice(0, 10)}` });
  }
  async onApplicationShutdown(): Promise<void> {
    await this.q.close();
  }
}

export interface RankJobData { orgId: string; projectId: string; setId?: string; engine?: string; due?: "daily" | "weekly" }
export interface RankQueue { enqueue(data: RankJobData): Promise<void> }
export const RANK_QUEUE = Symbol("RANK_QUEUE");

/** Same queue name as apps/worker/src/queue.ts. One job per project per UTC day, so repeat clicks cannot multiply provider spend. */
export class BullRankQueue implements RankQueue, OnApplicationShutdown {
  private readonly q: Queue<RankJobData>;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379") {
    const u = new URL(url);
    this.q = new Queue<RankJobData>("ddseo-rank", {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 2, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    });
  }
  async enqueue(data: RankJobData): Promise<void> {
    await this.q.add("rank", data, { jobId: `rank-${data.projectId}-${data.setId ?? data.engine ?? "all"}-${new Date().toISOString().slice(0, 10)}` });
  }
  async onApplicationShutdown(): Promise<void> { await this.q.close(); }
}

export interface AiJobData { orgId: string; cohortId: string }
export interface AiQueue { enqueue(data: AiJobData): Promise<void> }
export const AI_QUEUE = Symbol("AI_QUEUE");

/** Same queue name as apps/worker/src/queue.ts. One job per cohort per UTC day. */
export class BullAiQueue implements AiQueue, OnApplicationShutdown {
  private readonly q: Queue<AiJobData>;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379") {
    const u = new URL(url);
    this.q = new Queue<AiJobData>("ddseo-ai", {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 1, removeOnComplete: 1000, removeOnFail: 5000 },
    });
  }
  async enqueue(data: AiJobData): Promise<void> { await this.q.add("ai", data, { jobId: `ai-${data.cohortId}-${new Date().toISOString().slice(0, 10)}` }); }
  async onApplicationShutdown(): Promise<void> { await this.q.close(); }
}

/** Generic background task (render checks, change deliveries, local grids). Same queue name as apps/worker/src/tasks.ts. */
export interface TaskJobData { orgId: string; projectId: string; kind: string; params: Record<string, unknown>; dedupeKey: string }
export interface TaskQueue { enqueue(data: TaskJobData): Promise<void> }
export const TASK_QUEUE = Symbol("TASK_QUEUE");
export class BullTaskQueue implements TaskQueue, OnApplicationShutdown {
  private readonly q: Queue<TaskJobData>;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379") {
    const u = new URL(url);
    this.q = new Queue<TaskJobData>("ddseo-task", {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null },
      defaultJobOptions: { attempts: 2, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    });
  }
  async enqueue(data: TaskJobData): Promise<void> { await this.q.add(data.kind, data, { jobId: data.dedupeKey.replace(/:/g, "-") }); }
  async onApplicationShutdown(): Promise<void> { await this.q.close(); }
}
