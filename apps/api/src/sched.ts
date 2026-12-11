import os from "node:os";
import type pg from "pg";
import { withTenant } from "@ddseo/db";
import type { AiQueue, RankQueue } from "./queue.js";

type Env = Record<string, string | undefined>;
const truthy = (v: string) => v.toLowerCase() === "on" || v === "1" || v.toLowerCase() === "true";

/** Per-job scheduler switch. DDSEO_SCHED_<NAME> (on/off) wins; when unset the global DDSEO_SCHEDULERS (default on) decides. */
export function schedFlag(name: "REMINDERS" | "RETENTION" | "STALE", env: Env = process.env): boolean {
  const own = env[`DDSEO_SCHED_${name}`];
  if (own !== undefined && own !== "") return truthy(own);
  return (env.DDSEO_SCHEDULERS ?? "on").toLowerCase() !== "off";
}

/** Window for scheduled provider collection, hours in Asia/Dubai (UTC+4, no DST): start inclusive, end exclusive. Default 01:00-06:00. */
export const DUBAI_OFFSET_H = 4;
export function dubaiHour(now: Date): number { return (now.getUTCHours() + DUBAI_OFFSET_H) % 24; }
export function dubaiDay(now: Date): string { return new Date(now.getTime() + DUBAI_OFFSET_H * 3_600_000).toISOString().slice(0, 10); }
/** Weekly rank schedules run on Monday (Asia/Dubai). */
export function isWeeklyDay(now: Date): boolean { return new Date(now.getTime() + DUBAI_OFFSET_H * 3_600_000).getUTCDay() === 1; }
export function inWindow(now: Date, startH = 1, endH = 6): boolean { const h = dubaiHour(now); return startH <= endH ? h >= startH && h < endH : h >= startH || h < endH; }

export interface CollectGate { ok: boolean; reason: "ok" | "no_keys" | "outside_window" | "load" | "disabled" }
/** Rank/AI scheduled collection runs only with DataForSEO keys, inside the window, and while the 5-minute load average is at or below the threshold (default 3.0 on this 4-CPU host). */
export function collectGate(opts: { env?: Env; now?: Date; load5?: number } = {}): CollectGate {
  const env = opts.env ?? process.env, now = opts.now ?? new Date(), load5 = opts.load5 ?? os.loadavg()[1]!;
  if (!(env.DFS_LOGIN && env.DFS_PASSWORD)) return { ok: false, reason: "no_keys" };
  if ((env.DDSEO_SCHED_COLLECT ?? "on").toLowerCase() === "off") return { ok: false, reason: "disabled" };
  const start = Number(env.SCHED_WINDOW_START_H ?? 1), end = Number(env.SCHED_WINDOW_END_H ?? 6);
  if (!inWindow(now, Number.isFinite(start) ? start : 1, Number.isFinite(end) ? end : 6)) return { ok: false, reason: "outside_window" };
  const max = Number(env.SCHED_MAX_LOAD5 ?? 3.0);
  if (load5 > (Number.isFinite(max) ? max : 3.0)) return { ok: false, reason: "load" };
  return { ok: true, reason: "ok" };
}

const done = new Set<string>();
/** Enqueues the daily rank and AI collection for workspaces with an ACTIVE licence (free workspaces are never scheduled). At most SCHED_COLLECT_MAX projects per tick; once per Asia/Dubai day per project/cohort. Returns what it queued. */
export async function sweepScheduledCollection(pool: pg.Pool, q: { rank: RankQueue; ai: AiQueue }, opts: { env?: Env; now?: Date; load5?: number } = {}): Promise<{ gate: CollectGate; rank: number; ai: number }> {
  const env = opts.env ?? process.env, now = opts.now ?? new Date(), gate = collectGate({ ...opts, env, now });
  if (!gate.ok) return { gate, rank: 0, ai: 0 };
  const day = dubaiDay(now), weekly = isWeeklyDay(now), cap = Number(env.SCHED_COLLECT_MAX ?? 10) || 10;
  for (const k of done) if (!k.startsWith(day)) done.delete(k);
  const orgs = (await pool.query("SELECT DISTINCT redeemed_org AS org FROM licences WHERE status = 'redeemed' AND NOT suspended AND expires_at > now() AND redeemed_org IS NOT NULL")).rows as { org: string }[];
  let rank = 0, ai = 0;
  for (const { org } of orgs) {
    if (rank >= cap) break;
    const found = await withTenant(org, async (db) => ({
      projects: (await db.query("SELECT DISTINCT p.id FROM projects p JOIN keyword_sets s ON s.project_id = p.id JOIN keywords k ON k.keyword_set_id = s.id WHERE p.archived_at IS NULL AND NOT p.is_demo AND (s.schedule = 'daily' OR (s.schedule = 'weekly' AND $1::boolean))", [weekly])).rows as { id: string }[],
      cohorts: (await db.query("SELECT c.id FROM prompt_cohorts c JOIN projects p ON p.id = c.project_id WHERE p.archived_at IS NULL AND NOT p.is_demo AND c.version = (SELECT max(version) FROM prompt_cohorts x WHERE x.project_id = c.project_id AND x.name = c.name) AND (c.schedule = 'daily' OR (c.schedule = 'weekly' AND $1::boolean))", [weekly])).rows as { id: string }[],
    }), pool).catch(() => ({ projects: [], cohorts: [] }));
    for (const p of found.projects) { const key = `${day}:r:${p.id}`; if (rank >= cap || done.has(key)) continue; done.add(key); await q.rank.enqueue({ orgId: org, projectId: p.id, due: weekly ? "weekly" : "daily" }); rank++; }
    for (const c of found.cohorts) { const key = `${day}:a:${c.id}`; if (ai >= cap || done.has(key)) continue; done.add(key); await q.ai.enqueue({ orgId: org, cohortId: c.id }); ai++; }
  }
  return { gate, rank, ai };
}

/** Weekly PageSpeed collection (Monday, Asia/Dubai, inside the collection window and under the load guard). Inert without PAGESPEED_API_KEY. At most SCHED_PSI_MAX projects per tick, once per project per day. */
export async function sweepPsi(pool: pg.Pool, tasks: { enqueue(d: { orgId: string; projectId: string; kind: string; params: Record<string, unknown>; dedupeKey: string }): Promise<void> }, opts: { env?: Env; now?: Date; load5?: number } = {}): Promise<{ queued: number; reason: string }> {
  const env = opts.env ?? process.env, now = opts.now ?? new Date();
  if (!env.PAGESPEED_API_KEY) return { queued: 0, reason: "no_key" };
  if (!isWeeklyDay(now)) return { queued: 0, reason: "not_monday" };
  if (!inWindow(now, Number(env.SCHED_WINDOW_START_H ?? 1) || 1, Number(env.SCHED_WINDOW_END_H ?? 6) || 6)) return { queued: 0, reason: "outside_window" };
  if ((opts.load5 ?? os.loadavg()[1]!) > (Number(env.SCHED_MAX_LOAD5 ?? 3.0) || 3.0)) return { queued: 0, reason: "load" };
  const day = dubaiDay(now), cap = Number(env.SCHED_PSI_MAX ?? 10) || 10;
  const orgs = (await pool.query("SELECT DISTINCT redeemed_org AS org FROM licences WHERE status = 'redeemed' AND NOT suspended AND expires_at > now() AND redeemed_org IS NOT NULL")).rows as { org: string }[];
  let queued = 0;
  for (const { org } of orgs) {
    if (queued >= cap) break;
    const ps = await withTenant(org, async (db) => (await db.query("SELECT id FROM projects WHERE archived_at IS NULL AND NOT is_demo")).rows as { id: string }[], pool).catch(() => []);
    for (const p of ps) { if (queued >= cap) break; await tasks.enqueue({ orgId: org, projectId: p.id, kind: "psi_collect", params: {}, dedupeKey: `psi:${p.id}:${day}` }); queued++; }
  }
  return { queued, reason: "ok" };
}
