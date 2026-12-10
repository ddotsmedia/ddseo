import type { Db } from "./client.js";

/** Stores one progress point: critical + high findings that are open vs resolved right now (plan 2X progress tracker). */
export async function recordProgress(db: Db, orgId: string, projectId: string, source: "crawl" | "recheck"): Promise<void> {
  await db.query(
    `INSERT INTO progress_snapshots (org_id, project_id, open_count, resolved_count, source)
     SELECT $1, $2, count(*) FILTER (WHERE state IN ('open','in_action'))::int, count(*) FILTER (WHERE state = 'resolved')::int, $3
       FROM findings WHERE project_id = $2 AND severity IN ('critical','high')`, [orgId, projectId, source]);
}
