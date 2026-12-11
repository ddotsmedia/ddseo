import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, ServiceUnavailableException, UnsupportedMediaTypeException, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { engineEnabled } from "@ddseo/shared";
import { RANK_QUEUE, type RankQueue } from "./queue.js";
import { KeywordCsvError, parseKeywordCsv } from "./keyword-import.js";
import { assertWithinLimit, consumeRate } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const MAX_KEYWORDS = 500;
const ENGINES = ["google", "bing", "yahoo", "yandex", "baidu", "youtube"] as const;
export interface SetSettings { tags?: unknown; country?: unknown; city?: unknown; devices?: unknown; engine?: unknown; depth?: unknown; schedule?: unknown; youtubeChannel?: unknown }
/** Validated tracker settings of a keyword set; only the given fields are returned. A non-Google engine needs its DDSEO_ENGINE_<NAME>=on flag. */
export function parseSetSettings(b: SetSettings | undefined): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (!b) return o;
  const bad = (m: string) => { throw new BadRequestException(m); };
  if (b.tags !== undefined) { if (!Array.isArray(b.tags) || b.tags.length > 10 || b.tags.some((x) => typeof x !== "string" || !x.trim() || x.length > 40)) bad("tags: up to 10 tags, 40 characters each"); o.tags = [...new Set((b.tags as string[]).map((x) => x.trim()))]; }
  if (b.country !== undefined) { if (b.country !== null && !(typeof b.country === "string" && /^[A-Z]{2}$/.test(b.country))) bad("country: two capital letters"); o.country = b.country; }
  if (b.city !== undefined) { if (b.city !== null && !(typeof b.city === "string" && b.city.trim().length >= 2 && b.city.length <= 80)) bad("city: 2-80 characters"); o.city = b.city === null ? null : (b.city as string).trim(); }
  if (b.devices !== undefined) { if (!Array.isArray(b.devices) || !b.devices.length || b.devices.some((x) => x !== "desktop" && x !== "mobile")) bad("devices: desktop and/or mobile"); o.devices = [...new Set(b.devices as string[])]; }
  if (b.engine !== undefined) { if (!ENGINES.includes(b.engine as never)) bad("engine: google, bing, yahoo, yandex, baidu or youtube"); if (!engineEnabled(b.engine as string)) throw new ConflictException({ code: "engine_disabled", message: "This search engine is not switched on yet." }); o.engine = b.engine; }
  if (b.depth !== undefined) { if (![10, 20, 50, 100].includes(b.depth as number)) bad("depth: 10, 20, 50 or 100"); o.depth = b.depth; }
  if (b.schedule !== undefined) { if (!["off", "daily", "weekly"].includes(b.schedule as string)) bad("schedule: off, daily or weekly"); o.schedule = b.schedule; }
  if (b.youtubeChannel !== undefined) { if (b.youtubeChannel !== null && !(typeof b.youtubeChannel === "string" && b.youtubeChannel.trim() && b.youtubeChannel.length <= 120)) bad("youtubeChannel: 1-120 characters"); o.youtube_channel = b.youtubeChannel === null ? null : (b.youtubeChannel as string).trim(); }
  return o;
}

@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class KeywordsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(RANK_QUEUE) private readonly ranks: RankQueue) {}

  @Post("projects/:projectId/keyword-sets")
  @Roles(...WRITE)
  async create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { name?: string; keywords?: { text?: string; lang?: string }[] } & SetSettings) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    const kws = (body?.keywords ?? []).map((k) => ({ text: k.text?.trim() ?? "", lang: (k.lang ?? "en").toLowerCase() }));
    if (kws.length === 0 || kws.length > MAX_KEYWORDS || kws.some((k) => !k.text || k.text.length > 200 || !/^[a-z]{2,3}$/.test(k.lang))) throw new BadRequestException(`1-${MAX_KEYWORDS} keywords with text (max 200 chars) and a 2-3 letter lang`);
    const st = parseSetSettings(body);
    await assertWithinLimit(this.pool, t.orgId, "trackedKeywords", kws.length);
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name, tags, country, city, devices, engine, depth, schedule, youtube_channel) VALUES ($1,$2,$3,coalesce($4::text[],'{}'::text[]),$5,$6,coalesce($7::text[],'{desktop}'::text[]),coalesce($8::text,'google'),coalesce($9::int,10),coalesce($10::text,'daily'),$11) RETURNING id, name", [t.orgId, projectId, name, st.tags ?? null, st.country ?? null, st.city ?? null, st.devices ?? null, st.engine ?? null, st.depth ?? null, st.schedule ?? null, st.youtube_channel ?? null])).rows[0];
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
  async rankCheck(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body?: { setId?: string; engine?: string }) {
    const setId = body?.setId, engine = body?.engine;
    if (setId !== undefined && !/^[0-9a-f-]{36}$/i.test(setId)) throw new BadRequestException("invalid setId");
    if (engine !== undefined && !ENGINES.includes(engine as never)) throw new BadRequestException("invalid engine");
    if (engine && !engineEnabled(engine)) throw new ConflictException({ code: "engine_disabled", message: "This search engine is not switched on yet." });
    if (!process.env.DFS_LOGIN || !process.env.DFS_PASSWORD) throw new ServiceUnavailableException("dataforseo_not_configured");
    const n = await withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT coalesce(sum(cardinality(s.devices)),0)::int AS n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 AND ($2::uuid IS NULL OR s.id = $2) AND ($3::text IS NULL OR s.engine = $3)", [projectId, setId ?? null, engine ?? null])).rows[0].n as number;
    }, this.pool);
    if (n === 0) throw new BadRequestException("add keywords first");
    await consumeRate(this.pool, t.orgId, "keywordLookupsPerDay", n);
    try { await this.ranks.enqueue({ orgId: t.orgId, projectId, ...(setId ? { setId } : {}), ...(engine ? { engine } : {}) }); } catch { throw new ServiceUnavailableException("could not enqueue rank check"); }
    return { status: "queued", keywords: n };
  }

  /** CSV import (keyword,volume,difficulty,cpc). Raw text/csv body up to 2 MB (app.ts). Accepted rows are stored in one transaction; empty metrics stay NULL. */
  @Post("projects/:projectId/keywords/import")
  @Roles(...WRITE)
  async importCsv(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown, @Query("filename") filename?: string) {
    if (typeof body !== "string") throw new UnsupportedMediaTypeException("upload a CSV file (Content-Type text/csv)");
    let parsed;
    try { parsed = parseKeywordCsv(body); } catch (e) { if (e instanceof KeywordCsvError) throw new BadRequestException(e.message); throw e; }
    const r = parsed.rows;
    if (r.length) await assertWithinLimit(this.pool, t.orgId, "trackedKeywords", r.length);
    const name = typeof filename === "string" ? filename.replace(/[\u0000-\u001f]/g, "").slice(0, 200) || null : null;
    return withTenant(t.orgId, async (db) => {
      const p = (await db.query("SELECT is_demo FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const imp = (await db.query("INSERT INTO keyword_imports (org_id, project_id, filename, row_count, status, is_demo) VALUES ($1,$2,$3,$4,'queued',$5) RETURNING id", [t.orgId, projectId, name, parsed.dataRows, p.is_demo])).rows[0];
      if (r.length) await db.query(
        "INSERT INTO keyword_import_rows (org_id, import_id, keyword, volume, difficulty, cpc, status) SELECT $1, $2, * FROM unnest($3::text[], $4::int[], $5::int[], $6::numeric[], $7::text[])",
        [t.orgId, imp.id, r.map((x) => x.keyword), r.map((x) => x.volume), r.map((x) => x.difficulty), r.map((x) => x.cpc), r.map((x) => x.status)]);
      await db.query("UPDATE keyword_imports SET status = 'ok' WHERE id = $1", [imp.id]);
      return { id: imp.id, filename: name, rowCount: parsed.dataRows, imported: r.length, skipped: parsed.skipped.length, is_demo: p.is_demo, skippedRows: parsed.skipped.slice(0, 100) };
    }, this.pool);
  }

  @Get("projects/:projectId/keywords/imports")
  listImports(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query(
      "SELECT i.id, i.filename, i.row_count, i.status, i.created_at, i.is_demo, (SELECT count(*)::int FROM keyword_import_rows r WHERE r.import_id = i.id) AS imported FROM keyword_imports i WHERE i.project_id = $1 ORDER BY i.created_at DESC LIMIT 50", [projectId])).rows;
    }, this.pool);
  }

  @Delete("projects/:projectId/keywords/imports/:importId") @HttpCode(200) @Roles(...WRITE)
  async deleteImport(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("importId", ParseUUIDPipe) importId: string) {
    const n = await withTenant(t.orgId, async (db) => (await db.query("DELETE FROM keyword_imports WHERE id = $1 AND project_id = $2", [importId, projectId])).rowCount, this.pool);
    if (!n) throw new NotFoundException("import not found");
    return { ok: true };
  }
}
