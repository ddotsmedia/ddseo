import { ForbiddenException } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { LICENCE_LIMITS, aedToUsd, licenceState, planLimits, type LimitSet, type Tier, type TrialInfo } from "@ddseo/shared";
import { workspaceTrial } from "./trial.js";
import type pg from "pg";
import { isOwnerOrg } from "./admin.service.js";

export type LimitKind = "projects" | "crawledPagesPerMonth" | "trackedKeywords" | "aiPrompts";
export type RateKind = "keywordLookupsPerDay" | "aiPromptRunsPerWeek";
const LABEL: Record<LimitKind | RateKind, string> = { projects: "projects", crawledPagesPerMonth: "audited pages this month", trackedKeywords: "tracked keywords", aiPrompts: "AI prompts", keywordLookupsPerDay: "keyword lookups per day", aiPromptRunsPerWeek: "AI prompt checks per week" };
const RATE_EVENT: Record<RateKind, { event: "keywordLookup" | "aiPromptRun"; windowSql: string }> = {
  keywordLookupsPerDay: { event: "keywordLookup", windowSql: "interval '1 day'" },
  aiPromptRunsPerWeek: { event: "aiPromptRun", windowSql: "interval '7 days'" },
};

/** Free-tier enforcement switch. On everywhere except the legacy test suites, which set FREE_TIER_LIMITS=0 and are unlimited as before. */
export const freeTierEnforced = () => process.env.FREE_TIER_LIMITS !== "0";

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

/** Rolling usage for the rate-limited resources (units used in the last day / week). */
export async function rateUsage(pool: pg.Pool, orgId: string): Promise<Record<RateKind, number>> {
  return withTenant(orgId, async (db) => {
    const out = {} as Record<RateKind, number>;
    for (const [k, v] of Object.entries(RATE_EVENT) as [RateKind, (typeof RATE_EVENT)[RateKind]][])
      out[k] = Number((await db.query(`SELECT coalesce(sum(units),0) AS n FROM usage_events WHERE kind = $1 AND created_at > now() - ${v.windowSql}`, [v.event])).rows[0].n);
    return out;
  }, pool);
}

/** Licence limits with the platform admin's per-workspace overrides applied (only known keys, non-negative integers). */
export async function effectiveLimits(pool: pg.Pool, orgId: string, base: LimitSet = { ...LICENCE_LIMITS }): Promise<LimitSet> {
  const o = (await pool.query("SELECT limits FROM workspace_overrides WHERE org_id = $1", [orgId])).rows[0]?.limits as Record<string, unknown> | null | undefined;
  const out: Record<string, number> = { ...base };
  for (const k of Object.keys(LICENCE_LIMITS)) { const v = o?.[k]; if (typeof v === "number" && Number.isInteger(v) && v >= 0) out[k] = v; }
  return out as LimitSet;
}

export interface PlanInfo { tier: Tier; verified: boolean; limits: LimitSet | null; licenceState: ReturnType<typeof licenceState>["state"]; /** internal owner workspace (admin-owned): Growth limits, no expiry */ owner?: boolean; /** present once a trial exists for this workspace (any state); Growth limits apply only while active */ trial?: TrialInfo }

/**
 * Which plan a workspace is on. A licence is an upgrade, not a gate:
 *  - internal OWNER workspace (owned by a current platform admin, see admin.service ownerOrgIds) -> growth limits, never expires;
 *  - active licence -> growth (90-day entitlements, unchanged);
 *  - internal accounts (smoke user) -> unlimited;
 *  - everything else -> free, with the verified-site crawl bonus;
 *  - expired/suspended licences stay read-only (TenantGuard) and are not limited further here.
 */
export async function planOf(pool: pg.Pool, orgId: string, now = new Date()): Promise<PlanInfo> {
  if (freeTierEnforced() && await isOwnerOrg(pool, orgId)) return { tier: "growth", verified: false, limits: await effectiveLimits(pool, orgId, planLimits("growth", false)!), licenceState: "active", owner: true };
  const lic = (await pool.query("SELECT status, suspended, redeemed_at, expires_at FROM licences WHERE redeemed_org = coalesce((SELECT agency_org_id FROM agency_link_index WHERE client_org_id = $1), $1) AND status = 'redeemed'", [orgId])).rows[0];
  const state = licenceState(lic, now).state;
  if (state === "active") return { tier: "growth", verified: false, limits: await effectiveLimits(pool, orgId, planLimits("growth", false)!), licenceState: state };
  if (state === "expired" || state === "suspended") return { tier: "growth", verified: false, limits: null, licenceState: state };
  if (!freeTierEnforced()) return { tier: "internal", verified: false, limits: null, licenceState: state };
  const internal = (await pool.query("SELECT 1 FROM admin_member_index m JOIN users u ON u.id = m.user_id JOIN internal_accounts i ON i.email = lower(u.email) WHERE m.org_id = $1 LIMIT 1", [orgId])).rows[0];
  if (internal) return { tier: "internal", verified: false, limits: null, licenceState: state };
  // Trial (verified email, 7x24h): Growth limits until ends_at, judged on every call, so expiry needs no job. After it: free tier, data kept.
  const trial = await workspaceTrial(pool, orgId, now);
  if (trial?.info.state === "active") return { tier: "growth", verified: false, limits: await effectiveLimits(pool, orgId, planLimits("growth", false)!), licenceState: state, trial: trial.info };
  const verified = !!(await withTenant(orgId, async (db) => (await db.query("SELECT 1 FROM projects WHERE verified_at IS NOT NULL AND archived_at IS NULL LIMIT 1")).rows[0], pool));
  return { tier: "free", verified, limits: await effectiveLimits(pool, orgId, planLimits("free", verified)!), licenceState: state, ...(trial ? { trial: trial.info } : {}) };
}

/** Limits that bind this workspace now; null = unlimited. */
export async function activeLimits(pool: pg.Pool, orgId: string): Promise<LimitSet | null> { return (await planOf(pool, orgId)).limits; }

const limitError = (plan: PlanInfo, kind: LimitKind | RateKind, used: number, max: number) => new ForbiddenException({
  statusCode: 403, code: "limit_reached", kind, used, limit: max, tier: plan.tier, upgrade: plan.tier === "free" || plan.trial?.state === "active",
  message: plan.tier === "free" || plan.trial?.state === "active"
    ? `The free plan allows ${max} ${LABEL[kind]} and you are using ${used}. Add a licence key to upgrade, or archive or remove some.`
    : `Your licence allows ${max} ${LABEL[kind]} and you are using ${used}. Archive or remove some, or ask for an upgrade.`,
});

/** Throws a friendly 403 {code:"limit_reached"} if adding `adding` of `kind` would exceed the plan. Returns the remaining allowance (Infinity when unlimited). */
export async function assertWithinLimit(pool: pg.Pool, orgId: string, kind: LimitKind, adding: number): Promise<number> {
  const plan = await planOf(pool, orgId);
  if (!plan.limits) return Infinity;
  const used = (await orgUsage(pool, orgId))[kind], max = plan.limits[kind];
  if (used + adding > max) throw limitError(plan, kind, used, max);
  return max - used - adding;
}

/** Monthly provider budget row for free workspaces: nothing may be spent without a budget row, so free workspaces get a small capped one. */
export async function ensureFreeBudget(pool: pg.Pool, orgId: string, plan: PlanInfo): Promise<void> {
  if ((plan.tier !== "free" && plan.trial?.state !== "active") || !plan.limits) return;
  const month = new Date().toISOString().slice(0, 7) + "-01";
  await withTenant(orgId, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) SELECT $1, $2::date, $3 WHERE NOT EXISTS (SELECT 1 FROM budgets WHERE org_id = $1 AND month = $2::date)", [orgId, month, aedToUsd(plan.limits!.providerSpendAedPerMonth)]), pool);
}

/** Rate-limited actions (keyword lookups per day, AI prompt checks per week): refuses when the rolling window is used up, otherwise records the use. */
export async function consumeRate(pool: pg.Pool, orgId: string, kind: RateKind, units: number): Promise<void> {
  const plan = await planOf(pool, orgId);
  if (!plan.limits) return;
  const used = (await rateUsage(pool, orgId))[kind], max = plan.limits[kind];
  if (used + units > max) throw limitError(plan, kind, used, max);
  await ensureFreeBudget(pool, orgId, plan);
  await withTenant(orgId, (db) => db.query("INSERT INTO usage_events (org_id, kind, units) VALUES ($1,$2,$3)", [orgId, RATE_EVENT[kind].event, units]), pool);
}
