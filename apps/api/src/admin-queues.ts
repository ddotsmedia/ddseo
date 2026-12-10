import type { OnApplicationShutdown } from "@nestjs/common";
import { Queue } from "bullmq";

export const QUEUE_ADMIN = Symbol("QUEUE_ADMIN");
/** Same names as the producers in queue.ts and the worker. Only these can be managed from the admin panel. */
export const ADMIN_QUEUE_NAMES = ["ddseo-crawl", "ddseo-collect", "ddseo-rank", "ddseo-ai", "ddseo-task"] as const;
export type QueueCounts = { waiting: number; active: number; delayed: number; failed: number; completed: number; paused: boolean };
export interface FailedJob { id: string; name: string; reason: string; attempts: number; at: number | null }
export interface QueueAdmin {
  counts(name: string): Promise<QueueCounts>;
  pause(name: string): Promise<void>;
  resume(name: string): Promise<void>;
  failed(name: string, limit: number): Promise<FailedJob[]>;
  retry(name: string, id: string): Promise<boolean>;
  remove(name: string, id: string): Promise<boolean>;
  redisInfo(): Promise<Record<string, string> | null>;
}

export class BullQueueAdmin implements QueueAdmin, OnApplicationShutdown {
  private qs = new Map<string, Queue>();
  constructor(private readonly url = process.env.REDIS_URL ?? "redis://localhost:6379") {}
  private q(name: string): Queue {
    let q = this.qs.get(name);
    if (!q) {
      const u = new URL(this.url);
      q = new Queue(name, { connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null } });
      this.qs.set(name, q);
    }
    return q;
  }
  async counts(name: string): Promise<QueueCounts> {
    const q = this.q(name), c = await q.getJobCounts("waiting", "active", "delayed", "failed", "completed");
    return { waiting: c.waiting ?? 0, active: c.active ?? 0, delayed: c.delayed ?? 0, failed: c.failed ?? 0, completed: c.completed ?? 0, paused: await q.isPaused() };
  }
  async pause(name: string) { await this.q(name).pause(); }
  async resume(name: string) { await this.q(name).resume(); }
  async failed(name: string, limit: number): Promise<FailedJob[]> {
    return (await this.q(name).getFailed(0, limit - 1)).map((j) => ({ id: String(j.id), name: j.name, reason: String(j.failedReason ?? "").slice(0, 300), attempts: j.attemptsMade, at: j.finishedOn ?? null }));
  }
  async retry(name: string, id: string) { const j = await this.q(name).getJob(id); if (!j) return false; await j.retry(); return true; }
  async remove(name: string, id: string) { const j = await this.q(name).getJob(id); if (!j) return false; await j.remove(); return true; }
  async redisInfo(): Promise<Record<string, string> | null> {
    try {
      const raw: string = await ((await this.q("ddseo-crawl").client) as unknown as { info(s: string): Promise<string> }).info("memory");
      return Object.fromEntries(raw.split(/\r?\n/).filter((l) => l.includes(":") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)]));
    } catch { return null; }
  }
  async onApplicationShutdown() { await Promise.all([...this.qs.values()].map((q) => q.close())); }
}
