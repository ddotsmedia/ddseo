import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import { withTenant } from "@ddseo/db";
import { LICENCE_DAYS, LICENCE_LIMITS, generateLicenceKey, hashLicenceKey, licenceState, normalizeLicenceKey } from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { sendDueReminders, sendRedeemedEmail } from "./reminders.js";
import { activeLimits, orgUsage } from "./usage.js";
import { AUTH, AuthGuard, PG_POOL, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";
import type { Auth } from "./auth.js";

const pepper = () => process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-licence-pepper";

/** Platform admin = signed-in user whose email is listed in ADMIN_EMAILS (comma separated). No list = no admins. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!session || !admins.includes(session.user.email.toLowerCase())) throw new ForbiddenException();
    req.userId = session.user.id;
    return true;
  }
}

const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`;

@Controller("api")
export class LicenceController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  // ---------------- admin ----------------
  /** Creates a batch. Plaintext keys are returned once (JSON + CSV); only hashes are stored. */
  @Post("admin/licences")
  @UseGuards(AdminGuard)
  async create(@Body() body: { count?: number; email?: string; domain?: string; batch?: string; days?: number }) {
    const count = Number(body?.count ?? 1);
    if (!Number.isInteger(count) || count < 1 || count > 500) throw new BadRequestException("count must be 1-500");
    const email = body?.email?.trim().toLowerCase() || null, domain = body?.domain?.trim().toLowerCase().replace(/^@/, "") || null;
    if (email && count > 1) throw new BadRequestException("an email-bound licence must be created one at a time");
    const days = Number.isInteger(body?.days) && body!.days! > 0 && body!.days! <= 365 ? body!.days! : LICENCE_DAYS;
    const batch = body?.batch?.trim().slice(0, 60) || new Date().toISOString().slice(0, 10);
    const keys: string[] = [];
    for (let i = 0; i < count; i++) {
      const key = generateLicenceKey();
      await this.pool.query("INSERT INTO licences (key_hash, key_hint, batch, bound_email, bound_domain, duration_days) VALUES ($1,$2,$3,$4,$5,$6)", [hashLicenceKey(key, pepper()), key.slice(-4), batch, email, domain, days]);
      keys.push(key);
    }
    const csv = ["key,batch,bound_email,bound_domain,duration_days", ...keys.map((k) => [k, batch, email ?? "", domain ?? "", String(days)].map(csvCell).join(","))].join("\n");
    return { batch, keys, csv };
  }

  /** Runs the reminder sweep now (also runs hourly in the API process). */
  @Post("admin/licence-reminders")
  @UseGuards(AdminGuard)
  async reminders() { return { sent: await sendDueReminders(this.pool) }; }

  @Get("admin/licences")
  @UseGuards(AdminGuard)
  async list(@Query("batch") batch?: string) {
    const rows = (await this.pool.query(
      `SELECT l.id, l.key_hint, l.batch, l.bound_email, l.bound_domain, l.status, l.suspended, l.duration_days, l.redeemed_at, l.expires_at, l.renewal_requested_at, l.created_at, l.org_name, u.email AS redeemed_email
         FROM licences l LEFT JOIN users u ON u.id = l.redeemed_by
        WHERE ($1::text IS NULL OR l.batch = $1) ORDER BY l.created_at DESC LIMIT 500`, [batch ?? null])).rows;
    return rows.map((r) => ({ ...r, ...licenceState(r) }));
  }

  @Post("admin/licences/:id/:action")
  @UseGuards(AdminGuard)
  async act(@Param("id", ParseUUIDPipe) id: string, @Param("action") action: string, @Body() body: { days?: number }) {
    const sql: Record<string, [string, unknown[]]> = {
      revoke: ["UPDATE licences SET status = 'revoked', redeemed_org = NULL WHERE id = $1 RETURNING id", [id]],
      suspend: ["UPDATE licences SET suspended = true WHERE id = $1 AND status = 'redeemed' RETURNING id", [id]],
      unsuspend: ["UPDATE licences SET suspended = false WHERE id = $1 RETURNING id", [id]],
      extend: ["UPDATE licences SET expires_at = greatest(expires_at, now()) + make_interval(days => $2), renewal_requested_at = NULL WHERE id = $1 AND status = 'redeemed' RETURNING id", [id, Number.isInteger(body?.days) && body!.days! > 0 && body!.days! <= 365 ? body!.days : LICENCE_DAYS]],
    };
    const q = sql[action];
    if (!q) throw new BadRequestException("action must be revoke, suspend, unsuspend or extend");
    const r = await this.pool.query(q[0], q[1]);
    if (!r.rows[0]) throw new NotFoundException("licence not found or action not applicable");
    return { id, action };
  }

  // ---------------- redeem + workspace status ----------------
  /** The signed-in user redeems a key for an organisation they own. Bound email/domain must match. One licence per org; a key works once. */
  @Post("licences/redeem")
  @UseGuards(AuthGuard)
  async redeem(@UserId() userId: string, @Body() body: { key?: string; orgId?: string }) {
    const key = normalizeLicenceKey(body?.key ?? "");
    if (!key || !body?.orgId || !/^[0-9a-f-]{36}$/i.test(body.orgId)) throw new BadRequestException("a valid licence key and orgId are required");
    const m = await withTenant(body.orgId, async (db) => (await db.query("SELECT m.role, o.name FROM memberships m JOIN organisations o ON o.id = m.org_id WHERE m.org_id = $1 AND m.user_id = $2", [body.orgId, userId])).rows[0], this.pool);
    const role = m?.role;
    if (role !== "owner") throw new ForbiddenException("only an organisation owner can redeem a licence");
    const email = ((await this.pool.query("SELECT email FROM users WHERE id = $1", [userId])).rows[0]?.email as string).toLowerCase();
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const l = (await c.query("SELECT id, status, bound_email, bound_domain, duration_days FROM licences WHERE key_hash = $1 FOR UPDATE", [hashLicenceKey(key, pepper())])).rows[0];
      // Same message for unknown, used and revoked keys: no key enumeration.
      if (!l || l.status !== "unused") throw new BadRequestException("This licence key is not valid.");
      if (l.bound_email && l.bound_email !== email) throw new BadRequestException("This licence key is reserved for another email address.");
      if (l.bound_domain && l.bound_domain !== email.split("@")[1]) throw new BadRequestException("This licence key is reserved for another company domain.");
      if ((await c.query("SELECT 1 FROM licences WHERE redeemed_org = $1 AND status = 'redeemed'", [body.orgId])).rows[0]) throw new BadRequestException("This organisation already has a licence.");
      const r = (await c.query("UPDATE licences SET status = 'redeemed', redeemed_by = $2, redeemed_org = $3, redeemed_at = now(), expires_at = now() + make_interval(days => $4), org_name = $5 WHERE id = $1 RETURNING expires_at", [l.id, userId, body.orgId, l.duration_days, m.name])).rows[0];
      await c.query("COMMIT");
      void sendRedeemedEmail(this.pool, email, m.name, r.expires_at, l.id).catch(() => {});
      return { redeemed: true, expiresAt: r.expires_at, limits: LICENCE_LIMITS };
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }

  @Get("licence")
  @UseGuards(AuthGuard, TenantGuard)
  async mine(@Tenant() t: TenantCtx) {
    const row = (await this.pool.query("SELECT status, suspended, redeemed_at, expires_at, renewal_requested_at FROM licences WHERE redeemed_org = $1 AND status = 'redeemed'", [t.orgId])).rows[0];
    return { ...licenceState(row), expiresAt: row?.expires_at ?? null, renewalRequestedAt: row?.renewal_requested_at ?? null, limits: LICENCE_LIMITS, usage: await orgUsage(this.pool, t.orgId), enforced: (await activeLimits(this.pool, t.orgId)) !== null, required: process.env.REQUIRE_LICENCE === "1" };
  }

  /** Notifies the platform owner (visible in admin as renewal_requested_at). Allowed while read-only. */
  @Post("licence/request-renewal")
  @UseGuards(AuthGuard, TenantGuard)
  async renewal(@Tenant() t: TenantCtx) {
    const r = await this.pool.query("UPDATE licences SET renewal_requested_at = now() WHERE redeemed_org = $1 AND status = 'redeemed' RETURNING id", [t.orgId]);
    if (!r.rows[0]) throw new NotFoundException("no licence to renew");
    return { requested: true };
  }
}
