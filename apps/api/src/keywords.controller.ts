import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { RANK_QUEUE, type RankQueue } from "./queue.js";
import { assertWithinLimit, consumeRate } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const MAX_KEYWORDS = 500;

@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class KeywordsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(RANK_QUEUE) private readonly ranks: RankQueue) {}

  @Post("projects/:projectId/keyword-sets")
  @Roles(...WRITE)
  async create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { name?: string; keywords?: { text?: string; lang?: string }[] }) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    const kws = (body?.keywords ?? []).map((k) => ({ text: k.text?.trim() ?? "", lang: (k.lang ?? "en").toLowerCase() }));
    if (kws.length === 0 || kws.length > MAX_KEYWORDS || kws.some((k) => !k.text || k.text.length > 200 || !/^[a-z]{2,3}$/.test(k.lang))) throw new BadRequestException(`1-${MAX_KEYWORDS} keywords with text (max 200 chars) and a 2-3 letter lang`);
    await assertWithinLimit(this.pool, t.orgId, "trackedKeywords", kws.length);
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,$3) RETURNING id, name", [t.orgId, projectId, name])).rows[0];
      for (const k of kws) await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,$3,$4)", [t.orgId, set.id, k.text, k.lang]);
      return { ...set, keywords: kws.length };
    }, this.pool);
  }

  /** Keywords with their latest rank observation. rank null + status ok = not in the top depth; other statuses carry no rank. */
  @Get("projects/:projectId/keyword-sets")
  async list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT s.id AS set_id, s.name AS set_name, k.text, k.lang, o.status, o.observed_at, o.value->'rank' AS rank, o.value->>'url' AS url, o.value->'depth' AS depth, v.observed_at AS last_ok_at, v.value->'rank' AS last_ok_rank
         FROM keyword_sets s JOIN keywords k ON k.keyword_set_id = s.id
         LEFT JOIN LATERAL (SELECT status, observed_at, value FROM observations WHERE project_id = s.project_id AND subject_type = 'keyword_rank' AND subject_id = k.text ORDER BY observed_at DESC LIMIT 1) o ON true
         LEFT JOIN LATERAL (SELECT observed_at, value FROM observations WHERE project_id = s.project_id AND subject_type = 'keyword_rank' AND subject_id = k.text AND status = 'ok' ORDER BY observed_at DESC LIMIT 1) v ON true
        WHERE s.project_id = $1 ORDER BY s.name, k.text`, [projectId])).rows, this.pool);
  }

  @Post("projects/:projectId/rank-check")
  @Roles(...WRITE)
  @HttpCode(202)
  async rankCheck(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    if (!process.env.DFS_LOGIN || !process.env.DFS_PASSWORD) throw new ServiceUnavailableException("dataforseo_not_configured");
    const n = await withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT count(*)::int AS n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1", [projectId])).rows[0].n as number;
    }, this.pool);
    if (n === 0) throw new BadRequestException("add keywords first");
    await consumeRate(this.pool, t.orgId, "keywordLookupsPerDay", n);
    try { await this.ranks.enqueue({ orgId: t.orgId, projectId }); } catch { throw new ServiceUnavailableException("could not enqueue rank check"); }
    return { status: "queued", keywords: n };
  }
}
