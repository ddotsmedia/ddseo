import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { citationRate, citationSourceShare, collectionCoverage, mentionRate, normalizeText, type AiAnswerSample } from "@ddseo/shared";
import type pg from "pg";
import { AI_QUEUE, type AiQueue } from "./queue.js";
import { assertWithinLimit, consumeRate } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const SCRIPTS = ["latin", "arabic", "transliterated"];

interface Extraction { mentions: string[]; mentionsBrand: boolean; citedDomains: string[] }
type Row = { surface: string; method: string; status: string; extraction: Extraction | null; corrected: Extraction | null };

/** GEO: prompt cohorts (versioned), brand aliases, AI answer metrics per surface and method. Interface and model_api are never merged. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class GeoController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(AI_QUEUE) private readonly queue: AiQueue) {}

  @Post("projects/:projectId/cohorts")
  @Roles(...WRITE)
  async create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string,
    @Body() body: { name?: string; lang?: string; region?: string; prompts?: string[]; aliases?: { alias?: string; script?: string }[] }) {
    const name = body?.name?.trim(), lang = body?.lang?.toLowerCase(), region = body?.region?.toUpperCase();
    const prompts = (body?.prompts ?? []).map((p) => p.trim()).filter(Boolean);
    const aliases = (body?.aliases ?? []).map((a) => ({ alias: a.alias?.trim() ?? "", script: a.script ?? "latin" }));
    if (!name || name.length > 120 || !lang || !/^[a-z]{2,3}$/.test(lang) || !region || !/^[A-Z]{2}$/.test(region)) throw new BadRequestException("name, lang (2-3 letters) and region (2 letters) required");
    if (prompts.length === 0 || prompts.length > 200 || prompts.some((p) => p.length > 300)) throw new BadRequestException("1-200 prompts, max 300 chars each");
    if (aliases.length === 0 || aliases.some((a) => a.alias.length < 2 || a.alias.length > 120 || !SCRIPTS.includes(a.script))) throw new BadRequestException("at least one brand alias (2-120 chars; script latin|arabic|transliterated)");
    await assertWithinLimit(this.pool, t.orgId, "aiPrompts", prompts.length);
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const version = ((await db.query("SELECT coalesce(max(version), 0)::int AS v FROM prompt_cohorts WHERE project_id = $1 AND name = $2", [projectId, name])).rows[0].v as number) + 1;   // a changed cohort is a new version; history is never restated
      const id = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, version, lang, region, collection_policy) VALUES ($1,$2,$3,$4,$5,$6,'{}') RETURNING id", [t.orgId, projectId, name, version, lang, region])).rows[0].id as string;
      for (const p of prompts) await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,$3,'customer')", [t.orgId, id, p]);
      for (const a of aliases) await db.query("INSERT INTO brand_aliases (org_id, cohort_id, alias, script) VALUES ($1,$2,$3,$4)", [t.orgId, id, a.alias, a.script]);
      return { id, name, version, prompts: prompts.length, aliases: aliases.length };
    }, this.pool);
  }

  @Get("projects/:projectId/cohorts")
  async list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT c.id, c.name, c.version, c.lang, c.region, (SELECT count(*)::int FROM prompts p WHERE p.cohort_id = c.id) AS prompts,
              (SELECT coalesce(json_agg(a.alias), '[]') FROM brand_aliases a WHERE a.cohort_id = c.id) AS aliases,
              (SELECT max(observed_at) FROM ai_answers x WHERE x.cohort_id = c.id) AS last_collected
         FROM prompt_cohorts c WHERE c.project_id = $1 ORDER BY c.name, c.version DESC`, [projectId])).rows, this.pool);
  }

  @Post("cohorts/:id/collect")
  @Roles(...WRITE)
  @HttpCode(202)
  async collect(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    if (!process.env.DFS_LOGIN || !process.env.DFS_PASSWORD) throw new ServiceUnavailableException("dataforseo_not_configured");
    const ok = await withTenant(t.orgId, async (db) => (await db.query("SELECT (SELECT count(*)::int FROM prompts WHERE cohort_id = c.id) AS n FROM prompt_cohorts c WHERE c.id = $1", [id])).rows[0], this.pool);
    if (!ok) throw new NotFoundException("cohort not found");
    await consumeRate(this.pool, t.orgId, "aiPromptRunsPerWeek", Math.max(1, ok.n));
    try { await this.queue.enqueue({ orgId: t.orgId, cohortId: id }); } catch { throw new ServiceUnavailableException("could not enqueue collection"); }
    return { status: "queued" };
  }

  /** Metrics per (surface, method) series. Corrections win over the generated extraction. Denominators are successful eligible answers; coverage shows what failed. */
  @Get("cohorts/:id/metrics")
  async metrics(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => {
      const cohort = (await db.query("SELECT c.id, c.name, c.version, p.root_url FROM prompt_cohorts c JOIN projects p ON p.id = c.project_id WHERE c.id = $1", [id])).rows[0];
      if (!cohort) throw new NotFoundException("cohort not found");
      const own = new URL(cohort.root_url).hostname.replace(/^www\./, "");
      const rows = (await db.query<Row>("SELECT surface, method, status, extraction, corrected FROM ai_answers WHERE cohort_id = $1", [id])).rows;
      const series = new Map<string, Row[]>();
      for (const r of rows) series.set(`${r.method}:${r.surface}`, [...(series.get(`${r.method}:${r.surface}`) ?? []), r]);
      return {
        cohort: { id: cohort.id, name: cohort.name, version: cohort.version },
        series: [...series].map(([key, rs]) => {
          const samples: AiAnswerSample[] = rs.map((r) => { const e = r.corrected ?? r.extraction; return { status: r.status as AiAnswerSample["status"], eligible: true, mentionsBrand: !!e?.mentionsBrand, citedDomains: e?.citedDomains ?? [] }; });
          const sov = new Map<string, number>();
          for (const r of rs) if (r.status === "ok") for (const m of new Set(((r.corrected ?? r.extraction)?.mentions ?? []).map(normalizeText))) sov.set(m, (sov.get(m) ?? 0) + 1);
          return {
            method: key.split(":")[0], surface: key.split(":")[1], info_class: "observed",
            mentionRate: mentionRate(samples), citationRate: citationRate(samples, own), citationSourceShare: citationSourceShare(samples, own), coverage: collectionCoverage(samples, rs.length),
            mentionCounts: Object.fromEntries([...sov].sort((a, b) => b[1] - a[1])),
          };
        }),
      };
    }, this.pool);
  }

  @Get("cohorts/:id/answers")
  async answers(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT a.id, p.text AS prompt, a.surface, a.method, a.status, a.answer_text, a.citations, a.extraction, a.corrected, a.observed_at
         FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id WHERE a.cohort_id = $1 ORDER BY a.observed_at DESC LIMIT 200`, [id])).rows, this.pool);
  }

  /** Analyst correction of the generated extraction. Only ok answers can be corrected. */
  @Post("answers/:id/correct")
  @Roles(...WRITE)
  async correct(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: { mentionsBrand?: boolean; mentions?: string[]; citedDomains?: string[] }) {
    if (typeof body?.mentionsBrand !== "boolean") throw new BadRequestException("mentionsBrand (boolean) required");
    const corrected = { mentionsBrand: body.mentionsBrand, mentions: (body.mentions ?? []).map(String).slice(0, 50), citedDomains: (body.citedDomains ?? []).map(String).slice(0, 50), extractor: "analyst" };
    return withTenant(t.orgId, async (db) => {
      const r = await db.query("UPDATE ai_answers SET corrected = $2, corrected_by = $3 WHERE id = $1 AND status = 'ok' RETURNING id", [id, JSON.stringify(corrected), userId]);
      if (!r.rows[0]) throw new NotFoundException("answer not found or not correctable");
      return { id, corrected };
    }, this.pool);
  }
}
