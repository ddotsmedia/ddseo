import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Post, UseGuards, ConflictException } from "@nestjs/common";
import { isAdminEmail } from "./admin.service.js";
import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { AUTH, AuthGuard, PG_POOL, UserId } from "./tenant.js";
import type { Auth } from "./auth.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Account self-service. Both actions need the current password (re-verified here, not just the session). */
@Controller("api/account")
@UseGuards(AuthGuard)
export class AccountController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(AUTH) private readonly auth: Auth) {}

  private async verify(userId: string, current: unknown) {
    if (typeof current !== "string" || !current) throw new ForbiddenException("current password required");
    const r = await this.pool.query(`SELECT id, password FROM account WHERE "userId" = $1 AND "providerId" = 'credential'`, [userId]);
    const row = r.rows[0] as { id: string; password: string | null } | undefined;
    const ctx = await this.auth.$context;
    if (!row?.password || !(await ctx.password.verify({ hash: row.password, password: current }))) throw new ForbiddenException("current password is wrong");
    return { accountRowId: row.id, ctx };
  }

  /** Sends (or re-sends) the verification email. Verifying starts the 7-day trial. Outside production and without Resend, the link is returned so the flow can be tested from the outbox. */
  @Post("verify-email") @HttpCode(200)
  async verifyEmail(@UserId() userId: string) {
    const u = (await this.pool.query(`SELECT email, "emailVerified" AS ev FROM users WHERE id = $1`, [userId])).rows[0] as { email: string; ev: boolean } | undefined;
    if (!u) throw new BadRequestException("no such user");
    if (u.ev) return { verified: true, sent: false };
    await this.auth.api.sendVerificationEmail({ body: { email: u.email, callbackURL: "/dashboard" } });
    let devLink: string | undefined;
    if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
      const body = (await this.pool.query("SELECT body FROM email_outbox WHERE kind = 'verify_account' AND lower(to_email) = lower($1) ORDER BY created_at DESC LIMIT 1", [u.email])).rows[0]?.body as string | undefined;
      devLink = body?.match(/https?:\/\/\S+/)?.[0];
    }
    return { verified: false, sent: true, ...(devLink ? { devLink } : {}) };
  }

  /** Used by the app shell to show the Admin section and by Settings to nag about 2FA. Says nothing about other users. */
  @Get("status")
  async status(@UserId() userId: string) {
    const u = (await this.pool.query(`SELECT email, "twoFactorEnabled" AS tf, "emailVerified" AS ev FROM users WHERE id = $1`, [userId])).rows[0];
    return { emailVerified: !!u?.ev, admin: !!u && (await isAdminEmail(this.pool, u.email)), twoFactor: !!u?.tf, require2fa: process.env.ADMIN_REQUIRE_2FA !== "0" };
  }

  @Post("email")
  async changeEmail(@UserId() userId: string, @Body() body: { currentPassword?: string; newEmail?: string }) {
    const email = (body.newEmail ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new BadRequestException("invalid email");
    await this.verify(userId, body.currentPassword);
    try {
      await this.pool.query(`UPDATE users SET email = $1, "updatedAt" = now() WHERE id = $2`, [email, userId]);
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new ConflictException("email already in use");
      throw e;
    }
    return { ok: true, email };
  }

  @Post("password")
  async changePassword(@UserId() userId: string, @Body() body: { currentPassword?: string; newPassword?: string }) {
    const next = body.newPassword ?? "";
    if (next.length < 10 || next.length > 128) throw new BadRequestException("password must be 10 to 128 characters");
    const { accountRowId, ctx } = await this.verify(userId, body.currentPassword);
    const hash = await ctx.password.hash(next);
    await this.pool.query(`UPDATE account SET password = $1, "updatedAt" = now() WHERE id = $2`, [hash, accountRowId]);
    return { ok: true };
  }

  /**
   * "Delete my account": current password required, no workspace needed. Removes memberships, sessions, credentials and the user row.
   * Workspaces stay (support can reassign them). If other records still reference the user (licences, audit authorship) the row is
   * anonymised and disabled instead of removed: the sign-in, name and email are gone either way.
   */
  @Post("delete")
  @HttpCode(200)
  async remove(@UserId() userId: string, @Body() body: { currentPassword?: string; confirm?: string }) {
    if (body?.confirm !== "DELETE") throw new BadRequestException("confirm must be DELETE");
    await this.verify(userId, body.currentPassword);
    const orgs = (await this.pool.query("SELECT org_id FROM admin_member_index WHERE user_id = $1", [userId])).rows as { org_id: string }[];
    for (const o of orgs) await withTenant(o.org_id, (db) => db.query("DELETE FROM memberships WHERE user_id = $1", [userId]), this.pool);
    const c = await this.pool.connect();
    let removed = true;
    try {
      await c.query("BEGIN");
      await c.query('DELETE FROM session WHERE "userId" = $1', [userId]);
      await c.query('DELETE FROM account WHERE "userId" = $1', [userId]);
      await c.query('DELETE FROM "twoFactor" WHERE "userId" = $1', [userId]);
      await c.query("SAVEPOINT del");
      try { await c.query("DELETE FROM users WHERE id = $1", [userId]); }
      catch (e) {
        if ((e as { code?: string }).code !== "23503") throw e;
        removed = false;
        await c.query("ROLLBACK TO SAVEPOINT del");
        await c.query(`UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', name = NULL, disabled_at = now(), "updatedAt" = now() WHERE id = $1`, [userId]);
      }
      await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    return { ok: true, removed };
  }
}
