import { withTenant } from "@ddseo/db";
import { TRIAL_MS, normaliseTrialEmail, trialCompanyDomain, trialState, type TrialInfo } from "@ddseo/shared";
import type pg from "pg";

export type StartTrialResult = { ok: true; already: boolean } | { ok: false; reason: "unverified" | "internal" | "email_used" | "domain_used" | "no_user" };

/** Starts the 7-day trial for a user whose email is VERIFIED. One per normalised email and per company domain (free-mail domains excluded from the domain rule). Idempotent per user. The clock is injectable for tests. */
export async function startTrial(pool: pg.Pool, userId: string, now = new Date()): Promise<StartTrialResult> {
  const u = (await pool.query(`SELECT email, "emailVerified" AS verified FROM users WHERE id = $1`, [userId])).rows[0] as { email: string; verified: boolean } | undefined;
  if (!u) return { ok: false, reason: "no_user" };
  if (!u.verified) return { ok: false, reason: "unverified" };
  if ((await pool.query("SELECT 1 FROM internal_accounts WHERE email = lower($1)", [u.email])).rows[0]) return { ok: false, reason: "internal" };
  if ((await pool.query("SELECT 1 FROM trial_claims WHERE user_id = $1", [userId])).rows[0]) return { ok: true, already: true };
  const email = normaliseTrialEmail(u.email), domain = trialCompanyDomain(u.email);
  if ((await pool.query("SELECT 1 FROM trial_claims WHERE email_norm = $1", [email])).rows[0]) return { ok: false, reason: "email_used" };
  if (domain && (await pool.query("SELECT 1 FROM trial_claims WHERE company_domain = $1", [domain])).rows[0]) return { ok: false, reason: "domain_used" };
  try {
    await pool.query("INSERT INTO trial_claims (user_id, email_norm, company_domain, started_at, ends_at) VALUES ($1,$2,$3,$4,$5)", [userId, email, domain, now, new Date(now.getTime() + TRIAL_MS)]);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { ok: false, reason: domain && (await pool.query("SELECT 1 FROM trial_claims WHERE company_domain = $1", [domain])).rows[0] ? "domain_used" : "email_used" };
    throw e;
  }
  return { ok: true, already: false };
}

interface ClaimRow { id: string; started_at: Date; ends_at: Date; ended_early_at: Date | null; verified: boolean }
/** The trial that applies to a workspace (bound on first look: an owner's verified claim attaches to the first workspace they own that asks). null = no trial. Pure read apart from that idempotent binding. */
export async function workspaceTrial(pool: pg.Pool, orgId: string, now = new Date()): Promise<{ info: TrialInfo; claimId: string } | null> {
  const get = async (claimId?: string): Promise<ClaimRow | undefined> => (await pool.query(
    `SELECT c.id, c.started_at, c.ends_at, c.ended_early_at, u."emailVerified" AS verified FROM trial_claims c JOIN users u ON u.id = c.user_id
      WHERE ${claimId ? "c.id = $1" : "c.user_id IN (SELECT user_id FROM admin_member_index WHERE org_id = $1 AND role = 'owner')"} ORDER BY c.started_at LIMIT 1`, [claimId ?? orgId])).rows[0];
  let bound = (await withTenant(orgId, async (db) => (await db.query("SELECT claim_id FROM workspace_trials")).rows[0], pool))?.claim_id as string | undefined;
  let row: ClaimRow | undefined;
  if (bound) row = await get(bound);
  else {
    row = await get();
    if (!row) return null;
    try { await withTenant(orgId, (db) => db.query("INSERT INTO workspace_trials (org_id, claim_id) VALUES ($1,$2)", [orgId, row!.id]), pool); bound = row.id; }
    catch (e) { if ((e as { code?: string }).code === "23505") return null; throw e; }   // claim already applies to another workspace
  }
  if (!row) return null;
  const info = trialState(row, now);
  // an unverified user never holds an active trial (verified is required at grant time; re-checked here)
  return { info: row.verified ? info : { ...info, state: info.state === "active" ? "ended" : info.state, daysLeft: 0, day: 0, cta: false }, claimId: row.id };
}
