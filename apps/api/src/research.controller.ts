import { BadRequestException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards, HttpException } from "@nestjs/common";
import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError, type Db } from "@ddseo/db";
import { AI_VOLUME_ENDPOINT, AI_VOLUME_EST_USD, aiKeywordVolume, type AiVolume, type ProviderResult } from "@ddseo/providers";
import { CONVERSATIONAL_VERSION, conversationalReason, ObservationInput } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";
import { consumeRate } from "./usage.js";

export const AI_VOLUME = Symbol("AI_VOLUME");
/** Injected so tests never reach the provider; null = no DataForSEO credentials (feature shows "not set up"). */
export type AiVolumeFn = ((keywords: string[], o: { locationCode: number; languageName: string }) => Promise<ProviderResult<AiVolume[]>>) | null;
export const aiVolumeFromEnv = (env = process.env): AiVolumeFn =>
  env.DFS_LOGIN && env.DFS_PASSWORD ? (kw, o) => aiKeywordVolume({ login: env.DFS_LOGIN!, password: env.DFS_PASSWORD! }, kw, o) : null;

const WRITE = ["owner", "admin", "analyst"] as const;
const LOCATIONS: Record<string, number> = { AE: 2784, SA: 2682, QA: 2634, KW: 2414, BH: 2048, OM: 512, EG: 818, US: 2840, GB: 2826 };
const LANG_NAME: Record<string, string> = { en: "English", ar: "Arabic" };

/** Prompt research: real conversational queries from Search Console (observed) + provider-estimated AI volume (estimated, with methodology). */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class ResearchController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(AI_VOLUME) private readonly volume: AiVolumeFn) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  private async conversational(db: Db, projectId: string) {
    const rows = (await db.query<{ query: string; impressions: number; clicks: number; page: string | null }>(
      `SELECT DISTINCT ON (value->>'query', observed_at::date) value->>'query' AS query, (value->>'impressions')::numeric AS impressions, (value->>'clicks')::numeric AS clicks, value->>'page' AS page
         FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' ORDER BY value->>'query', observed_at::date, (value->>'impressions')::numeric DESC LIMIT 5000`, [projectId])).rows;
    const by = new Map<string, { query: string; impressions: number; clicks: number; page: string | null; reason: string }>();
    for (const r of rows) {
      const reason = conversationalReason(r.query);
      if (!reason) continue;
      const cur = by.get(r.query);
      if (!cur || Number(r.impressions) > cur.impressions) by.set(r.query, { query: r.query, impressions: Number(r.impressions), clicks: Number(r.clicks), page: r.page, reason });
    }
    return [...by.values()].sort((a, b) => b.impressions - a.impressions).slice(0, 50);
  }

  @Get("projects/:projectId/prompt-research")
  get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const conversational = await this.conversational(db, projectId);
      const vols = (await db.query<{ subject_id: string; value: { aiSearchVolume: number | null }; observed_at: Date }>(
        "SELECT DISTINCT ON (subject_id) subject_id, value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'ai_keyword_volume' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      return {
        version: CONVERSATIONAL_VERSION,
        conversational: { infoClass: "observed", source: "Google Search Console", rows: conversational.length ? conversational : null },
        aiVolume: { infoClass: "estimated", source: "DataForSEO AI keyword data", available: this.volume !== null, rows: vols.length ? vols.map((v) => ({ keyword: v.subject_id, aiSearchVolume: v.value.aiSearchVolume, observedAt: v.observed_at })).sort((a, b) => (b.aiSearchVolume ?? -1) - (a.aiSearchVolume ?? -1)) : null },
      };
    });
  }

  /** Fetches estimated AI volume for the top conversational queries and tracked keywords (max 50, one provider call, budgeted). */
  @Post("projects/:projectId/prompt-research/volumes")
  @Roles(...WRITE)
  fetchVolumes(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    if (!this.volume) throw new HttpException({ code: "dataforseo_not_configured", message: "AI search volume is not set up yet. It needs DataForSEO access." }, 503);
    const volume = this.volume;
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const market = (await db.query<{ country: string; lang: string }>("SELECT country, lang FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0] ?? { country: "AE", lang: "en" };
      const loc = LOCATIONS[market.country];
      if (!loc) throw new BadRequestException("This market is not supported for AI search volume yet.");
      const tracked = (await db.query<{ text: string }>("SELECT DISTINCT k.text FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 LIMIT 25", [projectId])).rows.map((r) => r.text);
      const kws = [...new Set([...(await this.conversational(db, projectId)).slice(0, 25).map((c) => c.query), ...tracked])].slice(0, 50);
      if (kws.length === 0) throw new BadRequestException("Connect Search Console or add tracked keywords first, so there are keywords to look up.");
      await consumeRate(this.pool, t.orgId, "keywordLookupsPerDay", kws.length);
      let reservation: string;
      try { reservation = await reserveBudget(t.orgId, AI_VOLUME_EST_USD, { pool: this.pool }); }
      catch (e) { if (e instanceof BudgetExceededError) throw new HttpException({ code: "budget_exceeded", message: "This workspace's monthly provider budget is used up." }, 429); throw e; }
      let r: ProviderResult<AiVolume[]>;
      try { r = await volume(kws, { locationCode: loc, languageName: LANG_NAME[market.lang] ?? "English" }); }
      catch (e) { await releaseBudget(t.orgId, reservation, { pool: this.pool }); throw e; }
      if (r.costUsd > 0) await settleBudget(t.orgId, reservation, { provider: "dataforseo", unit: AI_VOLUME_ENDPOINT, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: this.pool });
      else await releaseBudget(t.orgId, reservation, { pool: this.pool });
      const base = { projectId, infoClass: "estimated" as const, source: "dataforseo", method: "provider_labs" as const, methodology: r.methodology, sourceVersion: r.chargeRef, observedAt: r.observedAt, subjectType: "ai_keyword_volume", geo: market.country, lang: market.lang };
      const rows = r.status === "ok" && r.data ? r.data.filter((d) => d.aiSearchVolume !== null).map((d) => ({ ...base, subjectId: d.keyword, status: "ok" as const, value: { aiSearchVolume: d.aiSearchVolume } }))
        : [{ ...base, subjectId: "batch", status: r.status, value: null }];
      for (const raw of rows) {
        const o = ObservationInput.parse(raw);
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, geo, lang, source_version, status, value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
          [t.orgId, o.projectId, o.subjectType, o.subjectId, o.infoClass, o.source, o.method, o.methodology, o.observedAt, o.geo, o.lang, o.sourceVersion, o.status, o.value === null ? null : JSON.stringify(o.value)]);
      }
      return { status: r.status, keywords: kws.length, stored: r.status === "ok" ? rows.length : 0 };
    });
  }
}
