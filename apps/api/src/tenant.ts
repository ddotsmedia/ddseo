import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { fromNodeHeaders } from "better-auth/node";
import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { licenceState } from "@ddseo/shared";
import type { Auth } from "./auth.js";
import { isOwnerOrg } from "./admin.service.js";

export const AUTH = Symbol("AUTH");
export const PG_POOL = Symbol("PG_POOL");
export type Role = "owner" | "admin" | "analyst" | "client_viewer";
export interface TenantCtx { orgId: string; userId: string; role: Role }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valid Better Auth session required; sets req.userId. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(AUTH) private readonly auth: Auth, @Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new UnauthorizedException();
    // A user disabled by the platform admin is signed out everywhere (sessions are also deleted when disabling).
    if ((await this.pool.query("SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NOT NULL", [session.user.id])).rows[0]) throw new UnauthorizedException("account disabled");
    req.userId = session.user.id;
    return true;
  }
}

/** x-org-id is untrusted: membership is looked up inside that org's RLS context, so non-members get no row. */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(Reflector) private readonly reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const orgId = req.headers["x-org-id"];
    if (typeof orgId !== "string" || !UUID.test(orgId) || !req.userId) throw new ForbiddenException();
    const { rows } = await withTenant(orgId, (db) => db.query<{ role: Role }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [orgId, req.userId]), this.pool);
    const role = rows[0]?.role;
    if (!role) throw new ForbiddenException();
    // An expired, suspended or revoked licence makes the workspace read-only (renewal requests stay possible).
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !String(req.path).endsWith("/licence/request-renewal")) {
      const lic = (await this.pool.query("SELECT status, suspended, redeemed_at, expires_at FROM licences WHERE redeemed_org = coalesce((SELECT agency_org_id FROM agency_link_index WHERE client_org_id = $1), $1) AND status = 'redeemed'", [orgId])).rows[0];
      let s = licenceState(lic).state;
      if ((s === "expired" || s === "suspended") && process.env.FREE_TIER_LIMITS !== "0" && await isOwnerOrg(this.pool, orgId)) s = "active";   // internal owner workspace: never expires (admin hard suspension below still applies)
      if ((await this.pool.query("SELECT 1 FROM workspace_overrides WHERE org_id = $1 AND suspended", [orgId])).rows[0]) s = "suspended";   // admin hard suspension (works without a licence)
      // No licence = the free plan (limits are enforced in usage.ts); a licence is an upgrade, never a gate.
      if (s === "expired" || s === "suspended") throw new ForbiddenException({ statusCode: 403, message: "Your licence is not active: the workspace is read-only.", code: "licence_inactive" });
    }
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>("roles", [ctx.getHandler(), ctx.getClass()]);
    if (allowed && !allowed.includes(role)) throw new ForbiddenException();
    req.tenant = { orgId, userId: req.userId, role } satisfies TenantCtx;
    return true;
  }
}

export const Roles = (...roles: Role[]) => SetMetadata("roles", roles);
export const Tenant = createParamDecorator((_d: unknown, ctx: ExecutionContext): TenantCtx => ctx.switchToHttp().getRequest().tenant);
export const UserId = createParamDecorator((_d: unknown, ctx: ExecutionContext): string => ctx.switchToHttp().getRequest().userId);
