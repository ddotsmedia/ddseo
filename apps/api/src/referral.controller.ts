import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { REFERRAL_DAYS, REFERRAL_MAX_REWARDS, isReferralCode, makeReferralCode, normaliseReferralCode } from "@ddseo/shared";
import type pg from "pg";
import { sendMail, type SendFn } from "./mail.js";
import { RateLimiter, enforce } from "./ratelimit.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const limiter = new RateLimiter();
const web = () => (process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com").replace(/\/$/, "");

async function ensureCode(pool: pg.Pool, orgId: string): Promise<string> {
  const have = await withTenant(orgId, async (db) => (await db.query<{ code: string }>("SELECT code FROM referral_codes WHERE org_id = $1", [orgId])).rows[0]?.code, pool);
  if (have) return have;
  for (let i = 0; i < 5; i++) {
    const code = makeReferralCode();
    try {
      await pool.query("INSERT INTO referral_code_index (code, org_id) VALUES ($1,$2)", [code, orgId]);
      await withTenant(orgId, (db) => db.query("INSERT INTO referral_codes (org_id, code) VALUES ($1,$2) ON CONFLICT (org_id) DO NOTHING", [orgId, code]), pool);
      return (await withTenant(orgId, async (db) => (await db.query<{ code: string }>("SELECT code FROM referral_codes WHERE org_id = $1", [orgId])).rows[0]!.code, pool));
    } catch (e) { if ((e as { code?: string }).code !== "23505") throw e; }
  }
  throw new Error("could not allocate a referral code");
}

/** Referral: a workspace shares a code; when an invited company redeems a licence key, the referrer gets +30 days (max 12 rewards). One claim per invited workspace, never self-referral. */
@Controller("api/referral")
@UseGuards(AuthGuard, TenantGuard)
export class ReferralController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get()
  async mine(@Tenant() t: TenantCtx) {
    const manage = t.role === "owner" || t.role === "admin";
    const code = manage ? await ensureCode(this.pool, t.orgId) : null;
    const d = await withTenant(t.orgId, async (db) => ({
      claims: (await db.query("SELECT id, status, reward_days, claimed_at, rewarded_at FROM referral_claims ORDER BY claimed_at DESC LIMIT 50")).rows,
      credit: (await db.query<{ credit_days: number }>("SELECT credit_days FROM referral_codes WHERE org_id = $1", [t.orgId])).rows[0]?.credit_days ?? 0,
    }), this.pool);
    const referredBy = (await this.pool.query<{ status: string }>("SELECT 1 FROM referral_claim_index WHERE referred_org_id = $1", [t.orgId])).rows.length > 0;
    const rewarded = d.claims.filter((c) => c.status === "rewarded").length;
    return { code, link: code ? `${web()}/en/sign-up?ref=${code}` : null, days: REFERRAL_DAYS, max: REFERRAL_MAX_REWARDS, rewarded, creditDays: d.credit, claims: d.claims.map((c) => ({ id: c.id, status: c.status, rewardDays: c.reward_days, claimedAt: c.claimed_at, rewardedAt: c.rewarded_at })), referredBy, canManage: manage };
  }

  /** This workspace says "I was invited by <code>". Only the owner, only once, before the first reward is paid. */
  @Post("claim")
  @Roles("owner")
  @HttpCode(200)
  async claim(@Tenant() t: TenantCtx, @Body() body: { code?: string }) {
    enforce(limiter, `ref:${t.orgId}`, t.userId, 10, 3_600_000);
    const code = normaliseReferralCode(String(body?.code ?? ""));
    if (!isReferralCode(code)) throw new BadRequestException("This referral code is not valid.");
    const hit = (await this.pool.query<{ org_id: string }>("SELECT org_id FROM referral_code_index WHERE code = $1", [code])).rows[0];
    if (!hit) throw new BadRequestException("This referral code is not valid.");
    if (hit.org_id === t.orgId) throw new BadRequestException("You cannot use your own referral code.");
    if ((await this.pool.query("SELECT 1 FROM referral_claim_index WHERE referred_org_id = $1", [t.orgId])).rows[0]) throw new ConflictException("This workspace already used a referral code.");
    // Same person owning both workspaces is a self-referral, however it is dressed up.
    if ((await this.pool.query("SELECT 1 FROM admin_member_index a JOIN admin_member_index b ON a.user_id = b.user_id WHERE a.org_id = $1 AND b.org_id = $2 AND a.role = 'owner' AND b.role = 'owner'", [t.orgId, hit.org_id])).rows[0]) throw new BadRequestException("A referral must come from a different company.");
    if ((await this.pool.query("SELECT 1 FROM licences WHERE redeemed_org = $1 AND status = 'redeemed'", [t.orgId])).rows[0]) throw new ConflictException("Enter the referral code before redeeming a licence key.");
    const claimId = await withTenant(hit.org_id, async (db) => (await db.query<{ id: string }>("INSERT INTO referral_claims (org_id, referred_org_id, claimed_by) VALUES ($1,$2,$3) RETURNING id", [hit.org_id, t.orgId, t.userId])).rows[0]!.id, this.pool);
    await this.pool.query("INSERT INTO referral_claim_index (referred_org_id, referrer_org_id, claim_id) VALUES ($1,$2,$3)", [t.orgId, hit.org_id, claimId]);
    return { claimed: true, note: `When your licence key is redeemed, the company that invited you gets ${REFERRAL_DAYS} extra days.` };
  }
}

/** Called after a licence key was redeemed for `referredOrgId`. Pays the referrer once. Idempotent: the claim row flips pending -> rewarded exactly once. */
export async function applyReferralReward(pool: pg.Pool, referredOrgId: string, send?: SendFn): Promise<{ rewarded: boolean; days: number; credited?: boolean }> {
  const idx = (await pool.query<{ referrer_org_id: string; claim_id: string }>("SELECT referrer_org_id, claim_id FROM referral_claim_index WHERE referred_org_id = $1", [referredOrgId])).rows[0];
  if (!idx) return { rewarded: false, days: 0 };
  const ref = idx.referrer_org_id;
  return withTenant(ref, async (db) => {
    const claim = (await db.query<{ status: string }>("SELECT status FROM referral_claims WHERE id = $1 FOR UPDATE", [idx.claim_id])).rows[0];
    if (!claim || claim.status !== "pending") return { rewarded: false, days: 0 };
    const done = (await db.query<{ n: number }>("SELECT count(*)::int n FROM referral_claims WHERE status = 'rewarded'")).rows[0]!.n;
    if (done >= REFERRAL_MAX_REWARDS) { await db.query("UPDATE referral_claims SET status = 'skipped', note = 'reward limit reached' WHERE id = $1", [idx.claim_id]); return { rewarded: false, days: 0 }; }
    const ext = await db.query("UPDATE licences SET expires_at = greatest(expires_at, now()) + make_interval(days => $2) WHERE redeemed_org = $1 AND status = 'redeemed' AND NOT suspended RETURNING id", [ref, REFERRAL_DAYS]).catch(() => ({ rows: [] }));
    const credited = !ext.rows[0];
    if (credited) await db.query("UPDATE referral_codes SET credit_days = credit_days + $2 WHERE org_id = $1", [ref, REFERRAL_DAYS]);
    await db.query("UPDATE referral_claims SET status = 'rewarded', reward_days = $2, rewarded_at = now(), note = $3 WHERE id = $1", [idx.claim_id, REFERRAL_DAYS, credited ? "credited: applied when the referrer redeems a licence" : null]);
    await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,'system','referral.rewarded',$2,$3)", [ref, idx.claim_id, JSON.stringify({ days: REFERRAL_DAYS, credited })]);
    const owner = (await db.query<{ email: string }>("SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND m.role = 'owner' LIMIT 1", [ref])).rows[0];
    if (owner) await sendMail(pool, { to: owner.email, kind: "referral_reward", subject: credited ? `You earned ${REFERRAL_DAYS} extra days on DDSEO` : `Your DDSEO licence got ${REFERRAL_DAYS} extra days`, body: credited ? `A company you invited redeemed a licence key. ${REFERRAL_DAYS} extra days will be added when you redeem your own key.` : `A company you invited redeemed a licence key. Your licence now runs ${REFERRAL_DAYS} days longer. Thank you for spreading the word.`, dedupeKey: `referral:${idx.claim_id}` }, send);
    return { rewarded: true, days: REFERRAL_DAYS, credited };
  }, pool);
}

/** After a workspace redeems its own licence: add the days it earned as a referrer while it had none. */
export async function applyReferralCredit(pool: pg.Pool, orgId: string): Promise<number> {
  return withTenant(orgId, async (db) => {
    const c = (await db.query<{ credit_days: number }>("SELECT credit_days FROM referral_codes WHERE org_id = $1 FOR UPDATE", [orgId])).rows[0];
    if (!c || c.credit_days <= 0) return 0;
    const r = await db.query("UPDATE licences SET expires_at = expires_at + make_interval(days => $2) WHERE redeemed_org = $1 AND status = 'redeemed' RETURNING id", [orgId, c.credit_days]);
    if (!r.rows[0]) return 0;
    await db.query("UPDATE referral_codes SET credit_days = 0 WHERE org_id = $1", [orgId]);
    return c.credit_days;
  }, pool);
}
