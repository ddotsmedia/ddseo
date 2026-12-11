import { BadRequestException, CanActivate, Controller, ExecutionContext, Get, HttpException, HttpStatus, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe, Query, Req, Res, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { API_KEY_RE, API_RATE_PER_HOUR, LOOKER_DATASETS, hashApiKey, lookerCsv, openApiSpec, type LookerDataset } from "@ddseo/shared";
import type { Request, Response } from "express";
import type pg from "pg";
import { loadDataset } from "./datasets.js";
import { RateLimiter } from "./ratelimit.js";
import { PG_POOL, Tenant, type TenantCtx } from "./tenant.js";
import { planOf } from "./usage.js";

export const API_LIMITER = new RateLimiter();

/** Public API authentication: `Authorization: Bearer ddk_...` (or `?key=` on the .csv route only, for tools that cannot send headers). Only a hash is stored; revoked keys stop working at once. Read-only. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { tenant?: TenantCtx; apiKeyId?: string }>(), res = ctx.switchToHttp().getResponse<Response>();
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    const fromQuery = req.path.endsWith(".csv") && typeof req.query.key === "string" ? req.query.key : undefined;
    const key = bearer ?? fromQuery;
    if (!key || !API_KEY_RE.test(key)) throw new HttpException({ statusCode: 401, code: "invalid_api_key", message: "Send your API key as: Authorization: Bearer ddk_..." }, HttpStatus.UNAUTHORIZED);
    const hit = (await this.pool.query<{ org_id: string; key_id: string }>("SELECT org_id, key_id FROM api_key_index WHERE key_hash = $1", [hashApiKey(key)])).rows[0];
    const row = hit ? await withTenant(hit.org_id, async (db) => (await db.query<{ last_used_at: Date | null }>("SELECT last_used_at FROM api_keys WHERE id = $1 AND revoked_at IS NULL", [hit.key_id])).rows[0], this.pool) : undefined;
    if (!hit || !row) throw new HttpException({ statusCode: 401, code: "invalid_api_key", message: "This API key is not valid or was revoked." }, HttpStatus.UNAUTHORIZED);
    const plan = await planOf(this.pool, hit.org_id), max = API_RATE_PER_HOUR[plan.tier];
    const r = API_LIMITER.take(`api:${hit.key_id}`, max, 3_600_000);
    res.setHeader("X-RateLimit-Limit", String(max));
    if (!r.ok) { res.setHeader("Retry-After", String(r.retryAfterSec)); res.setHeader("X-RateLimit-Remaining", "0"); throw new HttpException({ statusCode: 429, code: "rate_limited", retryAfterSec: r.retryAfterSec, message: `Rate limit of ${max} requests per hour reached for this key.` }, HttpStatus.TOO_MANY_REQUESTS); }
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > 60_000) await withTenant(hit.org_id, (db) => db.query("UPDATE api_keys SET last_used_at = now() WHERE id = $1", [hit.key_id]), this.pool).catch(() => {});
    req.tenant = { orgId: hit.org_id, userId: "", role: "client_viewer" }; req.apiKeyId = hit.key_id;
    return true;
  }
}

@Controller("api/v1")
export class PublicApiController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("openapi.json")
  spec(@Req() req: Request) { return openApiSpec(`${(process.env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.get("host")}`).replace(/\/$/, "")}`); }

  @Get("projects")
  @UseGuards(ApiKeyGuard)
  async projects(@Tenant() t: TenantCtx) {
    return withTenant(t.orgId, async (db) => (await db.query("SELECT id, name, domain, root_url FROM projects WHERE archived_at IS NULL AND NOT is_demo ORDER BY created_at")).rows.map((r) => ({ id: r.id, name: r.name, domain: r.domain, rootUrl: r.root_url })), this.pool);
  }

  private async project(t: TenantCtx, id: string) {
    const ok = await withTenant(t.orgId, async (db) => (await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL AND NOT is_demo", [id])).rows[0], this.pool);
    if (!ok) throw new NotFoundException("project not found");
  }

  @Get("projects/:projectId/findings")
  @UseGuards(ApiKeyGuard)
  async findings(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("state") state?: string, @Query("severity") severity?: string, @Query("limit") limit?: string) {
    if (state && !["open", "in_action", "resolved", "dismissed"].includes(state)) throw new BadRequestException("invalid state");
    if (severity && !["critical", "high", "medium", "low"].includes(severity)) throw new BadRequestException("invalid severity");
    const n = Math.min(500, Math.max(1, Number.isInteger(Number(limit)) && limit ? Number(limit) : 100));
    await this.project(t, projectId);
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT f.id, f.rule_id, f.severity, f.state, f.affected_count, r.created_at AS first_seen FROM findings f JOIN crawl_runs r ON r.id = f.first_seen_run
        WHERE f.project_id = $1 AND ($2::text IS NULL OR f.state = $2) AND ($3::text IS NULL OR f.severity = $3)
        ORDER BY array_position(ARRAY['critical','high','medium','low'], f.severity), f.affected_count DESC LIMIT $4`, [projectId, state ?? null, severity ?? null, n])).rows.map((r) => ({ id: r.id, ruleId: r.rule_id, severity: r.severity, state: r.state, affectedUrls: r.affected_count, firstSeen: r.first_seen })), this.pool);
  }

  @Get("projects/:projectId/ranks")
  @UseGuards(ApiKeyGuard)
  async ranks(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    await this.project(t, projectId);
    const ds = await withTenant(t.orgId, (db) => loadDataset(db, projectId, "ranks"), this.pool);
    return ds.rows.map((r) => ({ keyword: r.keyword, position: r.position === "" ? null : r.position, previousPosition: r.previous_position === "" ? null : r.previous_position, url: r.url === "" ? null : r.url, checkedAt: r.checked_at }));
  }

  @Get("projects/:projectId/ai-metrics")
  @UseGuards(ApiKeyGuard)
  async ai(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    await this.project(t, projectId);
    const ds = await withTenant(t.orgId, (db) => loadDataset(db, projectId, "ai_metrics"), this.pool);
    return ds.rows.map((r) => ({ surface: r.surface, answers: r.answers, mentions: r.mentions, mentionRate: r.mention_rate === "" ? null : r.mention_rate, citations: r.citations }));
  }

  /** Looker Studio / Sheets / BI friendly CSV: stable snake_case header, ISO dates, no BOM. */
  @Get("projects/:projectId/export/:file")
  @UseGuards(ApiKeyGuard)
  async csv(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("file") file: string, @Res() res: Response) {
    const name = file.replace(/\.csv$/, "") as LookerDataset;
    if (!LOOKER_DATASETS.includes(name)) throw new NotFoundException(`dataset must be one of ${LOOKER_DATASETS.join(", ")}`);
    await this.project(t, projectId);
    const ds = await withTenant(t.orgId, (db) => loadDataset(db, projectId, name), this.pool);
    res.setHeader("content-type", "text/csv; charset=utf-8"); res.setHeader("cache-control", "no-store");
    res.end(lookerCsv(ds.rows, ds.headers));
  }
}
