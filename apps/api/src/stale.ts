import type { Db } from "@ddseo/db";
import type pg from "pg";

/** A run is stuck when its heartbeat (last_progress_at, updated by the worker on every saved page) has not moved for this long. Total duration does not matter. */
export const STALE_RUN_MINUTES = 10;
const REASON = `Crawl made no progress for ${STALE_RUN_MINUTES} minutes and was stopped automatically.`;
const SQL = `UPDATE crawl_runs SET status = 'failed', finished_at = now(), failure_reason = $1
  WHERE status = 'running' AND coalesce(last_progress_at, started_at, created_at) < now() - make_interval(mins => $2)`;

/** Marks crawls with no page progress for 10 minutes as failed, with a reason. Tenant-scoped (RLS) when called with a tenant Db. */
export async function failStaleRuns(db: Db, projectId?: string): Promise<number> {
  const r = projectId ? await db.query(`${SQL} AND project_id = $3`, [REASON, STALE_RUN_MINUTES, projectId]) : await db.query(SQL, [REASON, STALE_RUN_MINUTES]);
  return r.rowCount ?? 0;
}
/** Cross-tenant sweep; needs the owner pool (the runtime role only sees one org at a time). */
export async function sweepStaleRuns(ownerPool: pg.Pool): Promise<number> {
  const r = await ownerPool.query(SQL, [REASON, STALE_RUN_MINUTES]);
  return r.rowCount ?? 0;
}
