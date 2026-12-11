import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res, UseGuards } from "@nestjs/common";
import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError, type Db } from "@ddseo/db";
import { INTEL_ENDPOINT, INTEL_EST_USD, keywordIntelFromEnv, type KeywordIntel, type ProviderResult } from "@ddseo/providers";
import { KEYWORD_INTEL_VERSION, MARKETS, MAX_RIVALS, domainOverview, filterIdeas, gapCsv, ideasCsv, isQuestion, keywordGap, marketOf, mergeIdeas, rankedCsv, seedVariants, toCsv, type IdeaFilters, type KeywordIdea, type RankedKeyword } from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { consumeRate } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const KEYWORD_INTEL = Symbol("KEYWORD_INTEL");
export { keywordIntelFromEnv };
const WRITE = ["owner", "admin", "analyst"] as const;
const SOURCE = "DataForSEO Labs";
const HOST = /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z0-9-]{2,}$/;
const INTENTS = ["informational", "navigational", "commercial", "transactional"];

/** Hostname from a domain or URL; null when it is not a plain public-looking host (no IPs, no ports, no credentials). */
export function hostOf(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim() || input.length > 300) return null;
  try { const h = new URL(input.includes("://") ? input.trim() : `https://${input.trim()}`).hostname.replace(/^www\./, "").toLowerCase(); return HOST.test(h) && !/^\d+(\.\d+){3}$/.test(h) ? h : null; } catch { return null; }
}
const looksLikeUrl = (s: string) => !/\s/.test(s) && (/^https?:\/\//i.test(s) || hostOf(s) !== null);

const num = (v: unknown, lo = 0, hi = 1e9): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 60).slice(0, 10) : undefined);
export function parseFilters(f: any): IdeaFilters {
  const o: IdeaFilters = {};
  if (!f || typeof f !== "object") return o;
  for (const k of ["minVolume", "maxVolume", "minKd", "maxKd", "minWords", "maxWords", "minCpc", "maxCpc"] as const) { const v = num(f[k]); if (v !== undefined) o[k] = v; }
  if (strs(f.include)?.length) o.include = strs(f.include);
  if (strs(f.exclude)?.length) o.exclude = strs(f.exclude);
  const intents = strs(f.intents)?.filter((i) => INTENTS.includes(i)); if (intents?.length) o.intents = intents as IdeaFilters["intents"];
  const kinds = strs(f.kinds)?.filter((i) => ["idea", "related", "question"].includes(i)); if (kinds?.length) o.kinds = kinds as IdeaFilters["kinds"];
  if (typeof f.serpFeature === "string" && f.serpFeature.length < 40) o.serpFeature = f.serpFeature;
  if (f.trend === "rising" || f.trend === "falling") o.trend = f.trend;
  return o;
}

/** Keyword explorer, domain overview and keyword gap (plan 2Z K1-K3). Everything is an estimate from DataForSEO Labs; without keys the recorded sample fixtures answer and every response says sample:true. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class KeywordIntelController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(KEYWORD_INTEL) private readonly intel: KeywordIntel) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private meta() { return { info_class: "estimated", version: KEYWORD_INTEL_VERSION, source: SOURCE, sample: this.intel.sample }; }
  private async project(db: Db, projectId: string) {
    const p = (await db.query("SELECT root_url, name FROM projects WHERE id = $1", [projectId])).rows[0];
    if (!p) throw new NotFoundException("project not found");
    return { ...p, host: hostOf(p.root_url) } as { root_url: string; name: string; host: string | null };
  }
  private market(code: unknown, lang: unknown) {
    const m = marketOf(typeof code === "string" ? code : "AE");
    if (!m) throw new BadRequestException(`market must be one of ${MARKETS.map((x) => x.code).join(", ")}`);
    return { code: m.code, locationCode: m.location, languageCode: lang === "ar" ? "ar" : "en" };
  }

  /** Free-tier lookups (live only), provider kill switch/cap, and the spend budget around every live provider call. */
  private async paid<T>(t: TenantCtx, _calls: number, run: () => Promise<ProviderResult<T>>, unit: string): Promise<ProviderResult<T>> {
    if (this.intel.sample) return run();
    let reservation: string;
    try { reservation = await reserveBudget(t.orgId, INTEL_EST_USD, { pool: this.pool }); }
    catch (e) { if (e instanceof BudgetExceededError) throw new HttpException({ code: "budget_exceeded", message: "The monthly spend budget for provider data is used up or data is switched off. Try again next month or ask for a higher budget." }, 402); throw e; }
    let r: ProviderResult<T>;
    try { r = await run(); } catch (e) { await releaseBudget(t.orgId, reservation, { pool: this.pool }); throw e; }
    if (r.costUsd > 0) await settleBudget(t.orgId, reservation, { provider: "dataforseo", unit, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: this.pool });
    else await releaseBudget(t.orgId, reservation, { pool: this.pool });
    return r;
  }
  private lookups(t: TenantCtx, n: number) { return this.intel.sample ? Promise.resolve() : consumeRate(this.pool, t.orgId, "keywordLookupsPerDay", n); }
  private csv(res: Response, name: string, body: string) { res.setHeader("content-type", "text/csv; charset=utf-8"); res.setHeader("content-disposition", `attachment; filename="${name}.csv"`); return "﻿" + body; }

  @Get("projects/:projectId/keyword-intel")
  info(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const p = await this.project(db, projectId);
      const rivals = (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain LIMIT $2", [projectId, MAX_RIVALS])).rows.map((r) => r.domain);
      const queries = (await db.query("SELECT id, kind, label, params, created_at FROM explorer_queries WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50", [projectId])).rows;
      return { ...this.meta(), domain: p.host, rivals, queries, markets: MARKETS.map((m) => ({ code: m.code, name: m.name })) };
    });
  }

  /** Seed keyword or URL -> ideas / related / questions. A URL seed uses what that page's domain ranks for. */
  @Post("projects/:projectId/keyword-intel/explore")
  @Roles(...WRITE)
  async explore(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { seed?: string; market?: string; lang?: string; variants?: boolean; filters?: unknown; format?: string; limit?: number }, @Res({ passthrough: true }) res: Response) {
    const seed = (body?.seed ?? "").trim();
    if (!seed || seed.length > 200) throw new BadRequestException("seed required (keyword or URL, max 200 chars)");
    const m = this.market(body.market, body.lang);
    await this.tx(t, (db) => this.project(db, projectId));
    const limit = Math.min(Math.max(Number(body.limit) || 100, 10), 300);
    let ideas: KeywordIdea[], status: string, methodology: string | null = null, usedSeeds: { text: string; via: string | null }[] = [];
    if (looksLikeUrl(seed)) {
      const host = hostOf(seed);
      if (!host) throw new BadRequestException("that URL is not a valid public address");
      await this.lookups(t, 1);
      const r = await this.paid(t, 1, () => this.intel.ranked({ ...m, domain: host, limit }), INTEL_ENDPOINT.ranked);
      status = r.status; methodology = r.methodology;
      ideas = (r.data ?? []).map((k): KeywordIdea => ({ keyword: k.keyword, kind: isQuestion(k.keyword) ? "question" : "idea", volume: k.volume, kd: k.kd, intent: k.intent, cpc: k.cpc, trend: null, serpFeatures: [] }));
    } else {
      usedSeeds = seedVariants(seed, body.variants !== false);
      await this.lookups(t, usedSeeds.length);
      const lists: KeywordIdea[][] = []; status = "no_data";
      for (const s of usedSeeds) {
        const r = await this.paid(t, 1, () => this.intel.ideas({ ...m, seed: s.text, limit }), INTEL_ENDPOINT.ideas);
        methodology = methodology ?? r.methodology;
        if (r.status === "ok") { status = "ok"; lists.push((r.data ?? []).map((i) => ({ ...i, via: s.via ?? undefined }))); } else if (status !== "ok") status = r.status;
      }
      const words = seed.toLowerCase().split(/\s+/);
      ideas = mergeIdeas(lists).map((i) => ({ ...i, kind: isQuestion(i.keyword) ? "question" : words.some((w) => i.keyword.toLowerCase().includes(w)) ? "idea" : "related" }));
    }
    const filtered = filterIdeas(ideas, parseFilters(body.filters));
    if (body.format === "csv") return this.csv(res, "keyword-ideas", ideasCsv(filtered));
    return { ...this.meta(), status, methodology, market: m.code, seeds: usedSeeds, total: ideas.length, ideas: status === "ok" ? filtered.slice(0, 500) : null };
  }

  /** Any domain: what it ranks for, its best pages, an estimated traffic figure (labelled estimate + methodology) and competitors. */
  @Post("projects/:projectId/keyword-intel/domain")
  @Roles(...WRITE)
  async domain(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { domain?: string; market?: string; lang?: string; format?: string }, @Res({ passthrough: true }) res: Response) {
    const host = hostOf(body?.domain);
    if (!host) throw new BadRequestException("enter a domain such as example.com");
    const m = this.market(body.market, body.lang);
    await this.tx(t, (db) => this.project(db, projectId));
    await this.lookups(t, 2);
    const ranked = await this.paid(t, 1, () => this.intel.ranked({ ...m, domain: host, limit: 200 }), INTEL_ENDPOINT.ranked);
    if (body.format === "csv") return this.csv(res, `domain-${host}`, rankedCsv(ranked.data ?? []));
    const comp = await this.paid(t, 1, () => this.intel.competitors({ ...m, domain: host, limit: 20 }), INTEL_ENDPOINT.competitors);
    const rows = ranked.data ?? [];
    return {
      ...this.meta(), domain: host, market: m.code, status: ranked.status, methodology: ranked.methodology,
      overview: ranked.status === "ok" ? domainOverview(rows) : null,
      keywords: ranked.status === "ok" ? [...rows].sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1)).slice(0, 100) : null,
      competitors: comp.status === "ok" ? comp.data : null, competitorsStatus: comp.status,
    };
  }

  /** You vs up to 4 rivals. Views: missing (they rank, you do not), weak, strong, shared. */
  @Post("projects/:projectId/keyword-intel/gap")
  @Roles(...WRITE)
  async gap(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { domain?: string; rivals?: string[]; market?: string; lang?: string; format?: string; view?: string }, @Res({ passthrough: true }) res: Response) {
    const m = this.market(body.market, body.lang);
    const own = await this.tx(t, async (db) => (body?.domain ? { host: hostOf(body.domain) } : await this.project(db, projectId)));
    if (!own.host) throw new BadRequestException("your domain is not valid");
    const rivalsIn = Array.isArray(body?.rivals) ? body.rivals : [];
    if (rivalsIn.length > MAX_RIVALS) throw new BadRequestException(`compare against at most ${MAX_RIVALS} rivals`);
    const rivals = [...new Set(rivalsIn.map(hostOf))];
    if (!rivals.length || rivals.some((r) => !r)) throw new BadRequestException("add 1 to 4 valid rival domains");
    if (rivals.includes(own.host)) throw new BadRequestException("a rival cannot be your own domain");
    await this.lookups(t, rivals.length + 1);
    const you = await this.paid(t, 1, () => this.intel.ranked({ ...m, domain: own.host!, limit: 300 }), INTEL_ENDPOINT.ranked);
    const theirs: Record<string, RankedKeyword[]> = {}, failed: string[] = [];
    for (const r of rivals as string[]) { const x = await this.paid(t, 1, () => this.intel.ranked({ ...m, domain: r, limit: 300 }), INTEL_ENDPOINT.ranked); if (x.status === "ok") theirs[r] = x.data ?? []; else failed.push(r); }
    const ok = you.status === "ok" && Object.keys(theirs).length > 0;
    const rows = ok ? keywordGap(you.data ?? [], theirs) : null;
    const names = Object.keys(theirs);
    if (body.format === "csv") return this.csv(res, "keyword-gap", gapCsv((rows ?? []).filter((r) => !body.view || r.view === body.view), names));
    const counts = rows ? { missing: 0, weak: 0, strong: 0, shared: 0, ...Object.fromEntries(["missing", "weak", "strong", "shared"].map((v) => [v, rows.filter((r) => r.view === v).length])) } : null;
    return { ...this.meta(), domain: own.host, market: m.code, status: ok ? "ok" : you.status !== "ok" ? you.status : "no_data", rivals: names, failedRivals: failed, methodology: you.methodology, counts, rows: rows ? rows.slice(0, 500) : null };
  }

  // ---------------------------------------------------------------- saved explorer queries
  @Post("projects/:projectId/keyword-intel/queries")
  @Roles(...WRITE)
  save(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { kind?: string; label?: string; params?: Record<string, unknown> }) {
    const label = body?.label?.trim();
    if (!label || label.length > 120 || !["explore", "domain", "gap"].includes(body.kind ?? "")) throw new BadRequestException("kind (explore, domain, gap) and label (max 120 chars) required");
    const params = JSON.stringify(body.params ?? {});
    if (params.length > 4000) throw new BadRequestException("saved query too large");
    return this.tx(t, async (db) => {
      await this.project(db, projectId);
      if (Number((await db.query("SELECT count(*) AS n FROM explorer_queries WHERE project_id = $1", [projectId])).rows[0].n) >= 50) throw new BadRequestException("at most 50 saved searches; delete one first");
      return (await db.query("INSERT INTO explorer_queries (org_id, project_id, kind, label, params) VALUES ($1,$2,$3,$4,$5) RETURNING id, kind, label, params", [t.orgId, projectId, body.kind, label, params])).rows[0];
    });
  }
  @Delete("projects/:projectId/keyword-intel/queries/:id") @HttpCode(200) @Roles(...WRITE)
  async removeQuery(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.tx(t, async (db) => (await db.query("DELETE FROM explorer_queries WHERE id = $1 AND project_id = $2", [id, projectId])).rowCount);
    if (!n) throw new NotFoundException("saved search not found");
    return { ok: true };
  }

  // ---------------------------------------------------------------- keyword lists
  @Get("projects/:projectId/keyword-lists")
  lists(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => { await this.project(db, projectId); return (await db.query("SELECT l.id, l.name, l.market, l.created_at, (SELECT count(*)::int FROM keyword_list_items i WHERE i.list_id = l.id) AS items FROM keyword_lists l WHERE l.project_id = $1 ORDER BY l.created_at DESC", [projectId])).rows; });
  }
  @Post("projects/:projectId/keyword-lists")
  @Roles(...WRITE)
  async createList(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { name?: string; market?: string }) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    const m = this.market(body.market, "en");
    return this.tx(t, async (db) => {
      await this.project(db, projectId);
      if (Number((await db.query("SELECT count(*) AS n FROM keyword_lists WHERE project_id = $1", [projectId])).rows[0].n) >= 50) throw new BadRequestException("at most 50 lists per site");
      try { return (await db.query("INSERT INTO keyword_lists (org_id, project_id, name, market) VALUES ($1,$2,$3,$4) RETURNING id, name, market", [t.orgId, projectId, name, m.code])).rows[0]; }
      catch (e: any) { if (e?.code === "23505") throw new BadRequestException("a list with that name already exists"); throw e; }
    });
  }
  @Get("projects/:projectId/keyword-lists/:listId")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("listId", ParseUUIDPipe) listId: string) {
    return this.tx(t, async (db) => {
      const l = (await db.query("SELECT id, name, market FROM keyword_lists WHERE id = $1 AND project_id = $2", [listId, projectId])).rows[0];
      if (!l) throw new NotFoundException("list not found");
      const items = (await db.query("SELECT keyword, volume, kd, intent, cpc::float AS cpc, info_class, source, is_demo, added_at FROM keyword_list_items WHERE list_id = $1 ORDER BY added_at, keyword", [listId])).rows;
      return { ...l, info_class: "estimated", items };
    });
  }
  /** Adds keywords with the metrics shown when they were picked (provider estimates, null when unknown). Duplicates are ignored. */
  @Post("projects/:projectId/keyword-lists/:listId/items")
  @Roles(...WRITE)
  addItems(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("listId", ParseUUIDPipe) listId: string, @Body() body: { items?: { keyword?: string; volume?: number | null; kd?: number | null; intent?: string | null; cpc?: number | null }[] }) {
    const items = (body?.items ?? []).map((i) => ({ keyword: i.keyword?.trim() ?? "", volume: Number.isInteger(i.volume) ? i.volume! : null, kd: Number.isInteger(i.kd) ? i.kd! : null, intent: INTENTS.includes(i.intent ?? "") ? i.intent! : null, cpc: typeof i.cpc === "number" && Number.isFinite(i.cpc) ? i.cpc : null }));
    if (!items.length || items.length > 500 || items.some((i) => !i.keyword || i.keyword.length > 200)) throw new BadRequestException("1-500 keywords (max 200 chars each)");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM keyword_lists WHERE id = $1 AND project_id = $2", [listId, projectId])).rows[0]) throw new NotFoundException("list not found");
      let added = 0;
      for (const i of items) added += (await db.query("INSERT INTO keyword_list_items (org_id, list_id, keyword, volume, kd, intent, cpc, source, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,'dataforseo',$8) ON CONFLICT (list_id, keyword) DO NOTHING", [t.orgId, listId, i.keyword, i.volume, i.kd, i.intent, i.cpc, this.intel.sample])).rowCount ?? 0;
      return { added, skipped: items.length - added };
    });
  }
  @Post("projects/:projectId/keyword-lists/:listId/remove")
  @HttpCode(200) @Roles(...WRITE)
  removeItems(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("listId", ParseUUIDPipe) listId: string, @Body() body: { keywords?: string[] }) {
    const kws = (body?.keywords ?? []).filter((k) => typeof k === "string").slice(0, 500);
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM keyword_lists WHERE id = $1 AND project_id = $2", [listId, projectId])).rows[0]) throw new NotFoundException("list not found");
      return { removed: (await db.query("DELETE FROM keyword_list_items WHERE list_id = $1 AND keyword = ANY($2)", [listId, kws])).rowCount };
    });
  }
  @Delete("projects/:projectId/keyword-lists/:listId") @HttpCode(200) @Roles(...WRITE)
  async deleteList(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("listId", ParseUUIDPipe) listId: string) {
    const n = await this.tx(t, async (db) => (await db.query("DELETE FROM keyword_lists WHERE id = $1 AND project_id = $2", [listId, projectId])).rowCount);
    if (!n) throw new NotFoundException("list not found");
    return { ok: true };
  }
  @Get("projects/:projectId/keyword-lists/:listId/export")
  async exportList(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("listId", ParseUUIDPipe) listId: string, @Res({ passthrough: true }) res: Response) {
    const l = await this.list(t, projectId, listId);
    return this.csv(res, `keywords-${l.name.replace(/[^\w-]+/g, "_")}`, l.items.length ? toCsv(l.items.map((i: any) => ({ keyword: i.keyword, volume: i.volume ?? "", difficulty: i.kd ?? "", intent: i.intent ?? "", cpc: i.cpc ?? "", info_class: "estimated", sample_data: i.is_demo ? "yes" : "" }))) : "keyword,volume,difficulty,intent,cpc,info_class,sample_data\r\n");
  }
}
