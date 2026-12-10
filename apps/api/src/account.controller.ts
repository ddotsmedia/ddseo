import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, Post, UseGuards, ConflictException } from "@nestjs/common";
import { isAdminEmail } from "./admin.service.js";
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

  /** Used by the app shell to show the Admin section and by Settings to nag about 2FA. Says nothing about other users. */
  @Get("status")
  async status(@UserId() userId: string) {
    const u = (await this.pool.query(`SELECT email, "twoFactorEnabled" AS tf FROM users WHERE id = $1`, [userId])).rows[0];
    return { admin: !!u && (await isAdminEmail(this.pool, u.email)), twoFactor: !!u?.tf, require2fa: process.env.ADMIN_REQUIRE_2FA !== "0" };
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
}
