import { ForbiddenException } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { LICENCE_LIMITS, licenceState } from "@ddseo/shared";
import type pg from "pg";

export type LimitKind = "projects" | "crawledPagesPerMonth" | "trackedKeywords" | "aiPrompts";
const LABEL: Record<LimitKind, string> = { projects: "projects", crawledPagesPerMonth: "crawled pages this month", trackedKeywords: "tracked keywords", aiPrompts: "AI prompts" };

/** Current usage per limited resource for one org (demo projects do not count). */
export async function orgUsage(pool: pg.Pool, orgId: string): Promise<Record<LimitKind, number>> {
  return withTenant(orgId, async (db) => {
    const n = async (sql: string) => Number((await db.query(sql)).rows[0].n);
    return {
      projects: await n("SELECT count(*) AS n FROM projects WHERE archived_at IS NULL AND NOT is_demo"),
      crawledPagesPerMonth: await n("SELECT coalesce(sum(pages_crawled),0) AS n FROM crawl_runs WHERE created_at >= date_trunc('month', now())"),
      trackedKeywords: await n("SELECT count(*) AS n FROM keywords"),
      // prompts of the newest version of each cohort: older versions are history, not active load
      aiPrompts: await n("SELECT count(*) AS n FROM prompts p JOIN prompt_cohorts c ON c.id = p.cohort_id WHERE c.version = (SELECT max(version) FROM prompt_cohorts x WHERE x.project_id = c.project_id AND x.name = c.name)"),
    };
  }, pool);
}

/** Licence limits with the platform admin's per-workspace overrides applied (only known keys, non-negative integers). */
export async function effectiveLimits(pool: pg.Pool, orgId: string): Promise<typeof LICENCE_LIMITS> {
  const o = (await pool.query("SELECT limits FROM workspace_overrides WHERE org_id = $1", [orgId])).rows[0]?.limits as Record<string, unknown> | null | undefined;
  const out: Record<string, number> = { ...LICENCE_LIMITS };
  for (const k of Object.keys(LICENCE_LIMITS)) { const v = o?.[k]; if (typeof v === "number" && Number.isInteger(v) && v >= 0) out[k] = v; }
  return out as typeof LICENCE_LIMITS;
}

/** Limits bind only while a licence is active; workspaces without one (dev/demo, REQUIRE_LICENCE unset) are unlimited. */
export async function activeLimits(pool: pg.Pool, orgId: string): Promise<typeof LICENCE_LIMITS | null> {
  const lic = (await pool.query("SELECT status, suspended, redeemed_at, expires_at FROM licences WHERE redeemed_org = $1 AND status = 'redeemed'", [orgId])).rows[0];
  return licenceState(lic).state === "active" ? effectiveLimits(pool, orgId) : null;
}

/** Throws a friendly 403 {code:"limit_reached"} if adding `adding` of `kind` would exceed the licence. Returns the remaining allowance (Infinity when unlimited). */
export async function assertWithinLimit(pool: pg.Pool, orgId: string, kind: LimitKind, adding: number): Promise<number> {
  const limits = await activeLimits(pool, orgId);
  if (!limits) return Infinity;
  const used = (await orgUsage(pool, orgId))[kind], max = limits[kind];
  if (used + adding > max) throw new ForbiddenException({ statusCode: 403, code: "limit_reached", kind, used, limit: max, message: `Your licence allows ${max} ${LABEL[kind]} and you are using ${used}. Archive or remove some, or ask for an upgrade.` });
  return max - used - adding;
}
