import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { extractDoc, guardedFetch } from "@ddseo/crawler";
import { brandVariants, buildRedirectMap, checkContent, compareCrawls, docFromText, lostTrafficRisks, normaliseArabic, opportunityPriority, rankOpportunities, redirectRules, swapBrand, toCsv, OPPORTUNITY_METHODOLOGY, OPPORTUNITY_VERSION, type DraftDoc, type MapRow, type MigPage } from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { competitorWatch, refreshCompetitorPages } from "./competitor.js";
import { P2_DEPS, type P2Deps } from "./p2deps.js";
import { RateLimiter, enforce } from "./ratelimit.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";
import { assertWithinLimit } from "./usage.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const limiter = new RateLimiter();
const MAX_PAGES = 5000;

type CrawlPage = { url: string; title: string | null; h1: string[]; status_code: number | null; canonical: string | null; meta_robots: string | null; x_robots_tag: string | null; simhash: string | null; ct: string | null };
const toMig = (r: CrawlPage): MigPage => ({ url: r.url, title: r.title, h1: r.h1?.[0] ?? null, simhash: r.simhash, status: r.status_code, canonical: r.canonical, noindex: /noindex/i.test(`${r.meta_robots ?? ""} ${r.x_robots_tag ?? ""}`) });

/** Migration assistant, content checker, opportunity sizing, competitor watch, Arabic brand variants. Everything is computed from the workspace's own data; nothing here writes to a customer's site. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class P2ToolsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(P2_DEPS) private readonly deps: P2Deps = {}) {}
  private tx<T>(t: TenantCtx, projectId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return fn(db);
    }, this.pool);
  }

  // ---------------------------------------------------------------- Migration assistant
  private async runPages(db: Db, projectId: string, runId: string): Promise<MigPage[]> {
    if (!(await db.query("SELECT 1 FROM crawl_runs WHERE id = $1 AND project_id = $2 AND status = 'completed'", [runId, projectId])).rows[0]) throw new NotFoundException("crawl not found: choose a completed crawl of this project");
    return (await db.query<CrawlPage>(
      "SELECT url, title, h1, status_code, canonical, meta_robots, x_robots_tag, page_signals->>'simhash' AS simhash, content_type AS ct FROM crawl_pages WHERE crawl_run_id = $1 AND fetch_status = 'ok' ORDER BY url LIMIT $2", [runId, MAX_PAGES])).rows.filter((r) => (r.ct ?? "").includes("html") || r.ct === null).map(toMig);
  }
  private async latestRun(db: Db, projectId: string) { return (await db.query<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0]?.id; }

  /** Old -> new redirect map. Old pages = a past crawl and/or a pasted list; new pages = a chosen crawl (default: the latest). format: json | csv | nginx | apache. */
  @Post("projects/:projectId/migration/redirect-map")
  @HttpCode(200)
  async redirectMap(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { fromRunId?: string; toRunId?: string; oldUrls?: string[]; format?: string }, @Res() res: Response) {
    if (body?.oldUrls !== undefined && (!Array.isArray(body.oldUrls) || body.oldUrls.length > MAX_PAGES)) throw new BadRequestException(`oldUrls must be a list of up to ${MAX_PAGES} addresses`);
    const out = await this.tx(t, projectId, async (db) => {
      const old: MigPage[] = body?.fromRunId ? await this.runPages(db, projectId, body.fromRunId) : [];
      const have = new Set(old.map((o) => o.url));
      for (const u of body?.oldUrls ?? []) { const s = String(u).trim(); if (!s) continue; try { const url = new URL(s, "https://placeholder.invalid"); void url; } catch { throw new BadRequestException(`Not a valid address: ${s.slice(0, 80)}`); } if (!have.has(s)) { have.add(s); old.push({ url: s }); } }
      if (!old.length) throw new BadRequestException("Choose an earlier crawl or paste the old addresses.");
      const toId = body?.toRunId ?? (await this.latestRun(db, projectId));
      if (!toId) throw new BadRequestException("Run a crawl of the new site first.");
      const fresh = (await this.runPages(db, projectId, toId)).filter((p) => p.status === 200);
      return buildRedirectMap(old, fresh);
    });
    const rows: MapRow[] = out;
    const fmt = ["csv", "nginx", "apache"].includes(body?.format ?? "") ? body!.format! : "json";
    if (fmt === "json") return void res.json({ rows, summary: { total: rows.length, mapped: rows.filter((r) => r.to).length, unmapped: rows.filter((r) => !r.to).length, needReview: rows.filter((r) => r.to && (r.ambiguous || r.confidence < 0.7)).length } });
    res.setHeader("content-type", fmt === "csv" ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8"); res.setHeader("content-disposition", `attachment; filename="redirects.${fmt === "csv" ? "csv" : fmt === "nginx" ? "conf" : "htaccess"}"`);
    res.end(fmt === "csv" ? "﻿" + (rows.length ? toCsv(rows.map((r) => ({ from: r.from, to: r.to ?? "", method: r.method, confidence: r.confidence, needs_review: r.ambiguous || r.confidence < 0.7 ? "yes" : "" }))) : "") : redirectRules(rows, fmt as "nginx" | "apache"));
  }

  /** Pre/post migration crawl comparison plus the lost-traffic risk list from Search Console (clicks per old URL). */
  @Post("projects/:projectId/migration/compare")
  @HttpCode(200)
  async compare(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { beforeRunId?: string; afterRunId?: string }) {
    if (!body?.beforeRunId || !body?.afterRunId) throw new BadRequestException("beforeRunId and afterRunId required");
    return this.tx(t, projectId, async (db) => {
      const before = await this.runPages(db, projectId, body.beforeRunId!), after = await this.runPages(db, projectId, body.afterRunId!);
      const map = buildRedirectMap(before.filter((b) => !after.some((a) => a.url === b.url)), after.filter((p) => p.status === 200));
      const gsc = (await db.query<{ value: { page?: string; clicks?: number; impressions?: number } }>("SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok')", [projectId])).rows
        .filter((r) => r.value.page).map((r) => ({ page: r.value.page!, clicks: Number(r.value.clicks ?? 0), impressions: Number(r.value.impressions ?? 0) }));
      return { diff: compareCrawls(before, after), lostTraffic: gsc.length ? lostTrafficRisks(gsc, after, map) : null, searchConsoleConnected: gsc.length > 0, note: gsc.length ? "Clicks come from the latest Search Console import (connected data). A page with a suggested redirect target is not listed; check the map before relying on it." : "Connect Search Console to see which lost pages brought clicks." };
    });
  }

  // ---------------------------------------------------------------- Content checker
  /** Paste a draft (plain text with # headings, or HTML) or give a URL. Optional competitor URLs add the "terms the top results cover" check. No score. */
  @Post("content-check")
  @HttpCode(200)
  async contentCheck(@Tenant() t: TenantCtx, @Body() body: { text?: string; html?: string; url?: string; competitorUrls?: string[] }) {
    enforce(limiter, `cc:${t.orgId}`, t.userId, 30, 3_600_000);
    const guard = this.deps.guard;
    const fetchHtml = async (u: string) => { const r = await guardedFetch(u, { guard, timeoutMs: 12_000, maxBytes: 2_000_000, maxRedirects: 4 }); return r.ok && r.status === 200 && (r.headers["content-type"] ?? "").includes("html") ? r.body : null; };
    let doc: DraftDoc, source: "url" | "html" | "text";
    if (body?.url) { let u: URL; try { u = new URL(body.url); } catch { throw new BadRequestException("Enter a full address starting with https://"); } if (!/^https?:$/.test(u.protocol)) throw new BadRequestException("Enter a full address starting with https://"); const html = await fetchHtml(u.toString()); if (!html) throw new BadRequestException("That page could not be read. Check the address, or paste the text instead."); doc = extractDoc(html); source = "url"; }
    else if (typeof body?.html === "string" && body.html.trim()) { if (body.html.length > 500_000) throw new BadRequestException("The HTML is too long (max 500 KB)."); doc = extractDoc(body.html); source = "html"; }
    else if (typeof body?.text === "string" && body.text.trim()) { if (body.text.length > 200_000) throw new BadRequestException("The text is too long (max 200,000 characters)."); doc = docFromText(body.text); source = "text"; }
    else throw new BadRequestException("Paste a draft or give a page address.");
    const urls = (Array.isArray(body?.competitorUrls) ? body.competitorUrls : []).map((u) => String(u).trim()).filter(Boolean).slice(0, 3);
    const texts: string[] = []; let failed = 0;
    for (const u of urls) { try { const h = await fetchHtml(new URL(u).toString()); if (h) texts.push(extractDoc(h).text); else failed++; } catch { failed++; } }
    return { source, summary: { title: doc.title, words: doc.wordCount, lang: doc.lang, dir: doc.dir }, items: checkContent(doc, { competitorTexts: texts, competitorsGiven: failed }), competitorsRead: texts.length, note: "A checklist, not a score. Each item says what to look at; you decide what fits your page." };
  }

  // ---------------------------------------------------------------- Opportunity sizing
  @Get("projects/:projectId/opportunities")
  async opportunities(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const gsc = (await db.query<{ q: string; imp: number; pos: number; page: string | null }>(
        `SELECT lower(value->>'query') q, sum((value->>'impressions')::numeric)::float imp, (sum((value->>'position')::numeric * (value->>'impressions')::numeric) / nullif(sum((value->>'impressions')::numeric),0))::float pos, (array_agg(value->>'page' ORDER BY (value->>'impressions')::numeric DESC))[1] page
           FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok') GROUP BY 1`, [projectId])).rows;
      const ranks = (await db.query<{ kw: string; rank: number | null; url: string | null }>("SELECT DISTINCT ON (subject_id) subject_id AS kw, (value->>'rank')::int AS rank, value->>'url' AS url FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const imp = new Map(gsc.map((g) => [g.q, g]));
      const rows = new Map<string, { keyword: string; position: number | null; impressions?: number | null; url?: string | null }>();
      for (const g of gsc) if (g.pos != null) rows.set(g.q, { keyword: g.q, position: g.pos, impressions: g.imp, url: g.page });
      for (const r of ranks) { const k = r.kw.toLowerCase(), g = imp.get(k); if (r.rank !== null) rows.set(k, { keyword: k, position: r.rank, impressions: g?.imp ?? null, url: r.url ?? g?.page ?? null }); }
      const sized = rankOpportunities([...rows.values()]);
      const open = new Set((await db.query<{ title: string }>("SELECT title FROM actions WHERE project_id = $1 AND technical_status NOT IN ('verified','done')", [projectId])).rows.map((r) => r.title));
      return {
        version: OPPORTUNITY_VERSION, methodology: OPPORTUNITY_METHODOLOGY, info_class: "estimated",
        items: sized.map((r) => ({ ...r, hasAction: open.has(actionTitle(r.keyword)) })),
        unsized: [...rows.values()].filter((r) => r.position !== null && r.position > 3 && !sized.some((s) => s.keyword === r.keyword)).slice(0, 50).map((r) => ({ keyword: r.keyword, position: Math.round(r.position!) })),
        sources: { searchConsole: gsc.length > 0, rankTracker: ranks.length > 0 },
      };
    });
  }

  /** Turns an opportunity into a board card whose priority follows the estimated gain, so the actions list sorts by opportunity. */
  @Post("projects/:projectId/opportunities/action")
  @Roles(...WRITE)
  @HttpCode(201)
  async opportunityAction(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string; extraClicksLow?: number; extraClicksHigh?: number }) {
    const kw = String(body?.keyword ?? "").trim();
    if (!kw || kw.length > 120) throw new BadRequestException("keyword required");
    const mid = Math.max(0, ((Number(body?.extraClicksLow) || 0) + (Number(body?.extraClicksHigh) || 0)) / 2);
    return this.tx(t, projectId, async (db) => {
      const title = actionTitle(kw);
      if ((await db.query("SELECT 1 FROM actions WHERE project_id = $1 AND title = $2 AND technical_status NOT IN ('verified','done')", [projectId, title])).rows[0]) throw new ConflictException("There is already an open action for this keyword.");
      const r = (await db.query<{ id: string }>("INSERT INTO actions (org_id, project_id, title, priority_components, priority_score) VALUES ($1,$2,$3,$4,$5) RETURNING id", [t.orgId, projectId, title, JSON.stringify({ manual: true, opportunity: { version: OPPORTUNITY_VERSION, extraClicksMid: Math.round(mid), estimated: true } }), opportunityPriority(mid)])).rows[0]!;
      return { id: r.id, priority: opportunityPriority(mid) };
    });
  }

  // ---------------------------------------------------------------- Competitor watch
  @Get("projects/:projectId/competitor-watch")
  async watch(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    await this.tx(t, projectId, async () => 0);
    return competitorWatch(this.pool, t.orgId, projectId);
  }

  @Post("projects/:projectId/competitor-watch/run")
  @Roles(...WRITE)
  @HttpCode(200)
  async watchRun(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    await this.tx(t, projectId, async () => 0);
    enforce(limiter, `cw:${projectId}`, "manual", 3, 3_600_000);
    await this.pool.query("INSERT INTO sweep_index (kind, ref_id, org_id, project_id) VALUES ('competitors',$1,$2,$1) ON CONFLICT DO NOTHING", [projectId, t.orgId]);
    return refreshCompetitorPages(this.pool, t.orgId, projectId, { guard: this.deps.guard, gapMs: this.deps.gapMs ?? 500 });
  }

  // ---------------------------------------------------------------- Search update timeline (read)
  @Get("search-updates")
  async updates(@Query("from") from?: string, @Query("to") to?: string) {
    const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
    return (await this.pool.query("SELECT id, starts_on::text AS starts_on, name, kind, url, notes FROM search_updates WHERE ($1::date IS NULL OR starts_on >= $1) AND ($2::date IS NULL OR starts_on <= $2) ORDER BY starts_on", [ok(from), ok(to)])).rows;
  }

  /** Daily Search Console clicks with the Google update dates of the same range (chart markers). Connected data; days without data are absent, never 0. */
  @Get("projects/:projectId/search-series")
  async searchSeries(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("days") daysQ?: string) {
    const days = Math.min(365, Math.max(7, Number.isInteger(Number(daysQ)) && daysQ ? Number(daysQ) : 90));
    return this.tx(t, projectId, async (db) => {
      const series = (await db.query<{ date: string; clicks: number | null; impressions: number | null }>("SELECT to_char(observed_at, 'YYYY-MM-DD') AS date, (value->>'clicks')::float AS clicks, (value->>'impressions')::float AS impressions FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' AND observed_at > now() - make_interval(days => $2) ORDER BY observed_at", [projectId, days])).rows;
      const updates = (await this.pool.query("SELECT id, starts_on::text AS starts_on, name, kind, url FROM search_updates WHERE starts_on >= current_date - $1::int ORDER BY starts_on", [days])).rows;
      return { days, series, updates, info_class: "connected" };
    });
  }

  // ---------------------------------------------------------------- Arabic-first: transliterated brand variants
  @Get("projects/:projectId/brand-variants")
  async variants(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const p = (await db.query<{ name: string }>("SELECT name FROM projects WHERE id = $1", [projectId])).rows[0]!;
      const existing = (await db.query<{ alias: string; script: string }>("SELECT DISTINCT b.alias, b.script FROM brand_aliases b JOIN prompt_cohorts c ON c.id = b.cohort_id WHERE c.project_id = $1 ORDER BY b.alias", [projectId])).rows;
      const brand = existing[0]?.alias ?? p.name;
      return { brand, existing, suggestions: brandVariants(brand, existing.map((e) => e.alias)), note: "These spellings are generated guesses. Accept only the ones your customers really use. Accepted spellings are also matched in AI answers." };
    });
  }

  @Post("projects/:projectId/brand-variants/accept")
  @Roles(...WRITE)
  @HttpCode(200)
  async acceptVariants(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { brand?: string; aliases?: { alias: string; script: string }[]; trackKeywords?: boolean }) {
    const list = (Array.isArray(body?.aliases) ? body.aliases : []).filter((a) => typeof a?.alias === "string" && a.alias.trim() && a.alias.length <= 80 && ["latin", "arabic", "transliterated"].includes(a.script)).slice(0, 12);
    if (!list.length) throw new BadRequestException("Choose at least one spelling.");
    let kwPlan: { text: string; lang: string; set: string }[] = [];
    const result = await this.tx(t, projectId, async (db) => {
      const cohorts = (await db.query<{ id: string }>("SELECT DISTINCT ON (name) id FROM prompt_cohorts WHERE project_id = $1 ORDER BY name, version DESC", [projectId])).rows;
      let added = 0;
      for (const c of cohorts) {
        const have = new Set((await db.query<{ alias: string }>("SELECT alias FROM brand_aliases WHERE cohort_id = $1", [c.id])).rows.map((r) => normaliseArabic(r.alias)));
        for (const a of list) if (!have.has(normaliseArabic(a.alias))) { await db.query("INSERT INTO brand_aliases (org_id, cohort_id, alias, script) VALUES ($1,$2,$3,$4)", [t.orgId, c.id, a.alias.trim(), a.script]); have.add(normaliseArabic(a.alias)); added++; }
      }
      if (body?.trackKeywords && body?.brand) {
        const kws = (await db.query<{ text: string; lang: string; set: string }>("SELECT k.text, k.lang, k.keyword_set_id AS set FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1", [projectId])).rows;
        const have = new Set(kws.map((k) => normaliseArabic(k.text)));
        for (const k of kws) for (const a of list) { const sw = swapBrand(k.text, body.brand, a.alias.trim()); if (sw && !have.has(normaliseArabic(sw))) { have.add(normaliseArabic(sw)); kwPlan.push({ text: sw, lang: a.script === "latin" ? k.lang : "ar", set: k.set }); } }
      }
      return { aliasesAdded: added, cohorts: cohorts.length };
    });
    let keywordsAdded = 0;
    if (kwPlan.length) {
      kwPlan = kwPlan.slice(0, 30);
      await assertWithinLimit(this.pool, t.orgId, "trackedKeywords", kwPlan.length);
      keywordsAdded = await withTenant(t.orgId, async (db) => { for (const k of kwPlan) await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,$3,$4)", [t.orgId, k.set, k.text, k.lang]); return kwPlan.length; }, this.pool);
    }
    return { ...result, keywordsAdded };
  }
}
const actionTitle = (kw: string) => `Move "${kw}" into the top 3`;
