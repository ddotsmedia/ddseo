import { CanActivate, ExecutionContext, ForbiddenException, NotFoundException, HttpException, HttpStatus, Inject, Injectable, createParamDecorator } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type pg from "pg";
import { ADMIN_LIMITER, isAdminEmail } from "./admin.service.js";
import { clientIp } from "./ratelimit.js";
import { AUTH, PG_POOL } from "./tenant.js";
import type { Auth } from "./auth.js";

/** Platform admin = signed-in, enabled user whose CURRENT email is in the admins table (ADMIN_EMAILS only while that table is empty) and, unless ADMIN_REQUIRE_2FA=0, who has two-factor sign-in on. Rate limited per admin. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth, @Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    // When ADMIN_HOST is set, the admin API answers only on that host (nginx sets X-Forwarded-Host; the web app forwards it for server-side calls).
    const ah = process.env.ADMIN_HOST?.trim().toLowerCase();
    if (ah && String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0]?.trim().toLowerCase().replace(/:[0-9]+$/, "") !== ah) throw new NotFoundException();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new ForbiddenException();
    const u = (await this.pool.query(`SELECT email, "twoFactorEnabled" AS tf, disabled_at FROM users WHERE id = $1`, [session.user.id])).rows[0];
    if (!u || u.disabled_at || !(await isAdminEmail(this.pool, u.email))) throw new ForbiddenException();
    if (process.env.ADMIN_REQUIRE_2FA !== "0" && !u.tf) throw new ForbiddenException({ statusCode: 403, code: "admin_2fa_required", message: "Turn on two-factor sign-in in Settings to use the admin panel." });
    const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    for (const [k, max] of [[`all:${session.user.id}`, 600], ...(mutating ? [[`w:${session.user.id}`, 120] as [string, number]] : [])] as [string, number][]) {
      if (!ADMIN_LIMITER.take(k, max, 60_000).ok) throw new HttpException({ statusCode: 429, code: "rate_limited", message: "Too many admin requests. Slow down." }, HttpStatus.TOO_MANY_REQUESTS);
    }
    req.userId = session.user.id;
    req.admin = { userId: session.user.id, email: String(u.email).toLowerCase(), ip: clientIp(req) };
    return true;
  }
}

export const Adm = createParamDecorator((_d: unknown, ctx: ExecutionContext): import("./admin.service.js").AdminCtx => ctx.switchToHttp().getRequest().admin);
