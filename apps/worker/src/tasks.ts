import { Worker } from "bullmq";
import { withTenant, type Db } from "@ddseo/db";
import { ObservationInput } from "@ddseo/shared";
import type pg from "pg";
import { redisConnection } from "./queue.js";

export const TASK_QUEUE = "ddseo-task";
export interface TaskJobData { orgId: string; projectId: string; kind: string; params: Record<string, unknown>; dedupeKey: string }
export interface TaskContext { orgId: string; projectId: string; params: Record<string, unknown>; tx<T>(fn: (db: Db) => Promise<T>): Promise<T> }
export type TaskHandler = (ctx: TaskContext) => Promise<unknown>;

/** Runs one generic task per job. Handlers are registered by kind; an unknown kind fails loudly instead of being dropped. */
export async function runTask(job: TaskJobData, handlers: Record<string, TaskHandler>, pool?: pg.Pool) {
  const h = handlers[job.kind];
  if (!h) throw new Error(`no handler for task kind ${job.kind}`);
  return h({ orgId: job.orgId, projectId: job.projectId, params: job.params, tx: (fn) => withTenant(job.orgId, fn, pool) });
}
export function startTaskWorker(handlers: Record<string, TaskHandler>, o: { pool?: pg.Pool; connection?: ReturnType<typeof redisConnection> } = {}) {
  return new Worker<TaskJobData>(TASK_QUEUE, (job) => runTask(job.data, handlers, o.pool), { connection: o.connection ?? redisConnection(), concurrency: 1, lockDuration: 300_000 });
}

/** Append-only observation for a task result (class observed, method crawl_render). Failures carry no value. */
export async function storeTaskObservation(db: Db, orgId: string, projectId: string, subjectType: string, subjectId: string, status: "ok" | "failed" | "unavailable", value: unknown, o: { source?: string; infoClass?: "observed" | "connected" | "estimated"; method?: "crawl_render" | "manual" | "connector_api" | "provider_labs"; methodology?: string } = {}) {
  const ob = ObservationInput.parse({ projectId, infoClass: o.infoClass ?? "observed", source: o.source ?? "ddseo-renderer", method: o.method ?? "crawl_render", methodology: o.methodology, observedAt: new Date(), subjectType, subjectId, status, value: status === "ok" ? value : null });
  await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, status, value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [orgId, projectId, ob.subjectType, ob.subjectId, ob.infoClass, ob.source, ob.method, ob.methodology, ob.observedAt, ob.status, ob.value === null ? null : JSON.stringify(ob.value)]);
}
