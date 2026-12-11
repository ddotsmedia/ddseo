import { BadRequestException, Body, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { EMPTY_VOICE, briefPrompt, parseVoice, voiceFlagsFor, parseBrief, parseTitleMeta, parseUpgrades, titleMetaPrompt, topicCoverage, upgradePrompt } from "@ddseo/shared";
import { AI_ACTIONS_VERSION, PERCEPTION_VERSION, aggregatePerception, parsePerception, perceptionPrompt, type Perception, longTailPrompt, parseAngles, parseLongTail, serpPrompt, type SerpItemIn } from "@ddseo/shared";
import type pg from "pg";
import { SUMMARY_LLM, type SummaryLlm } from "./llm.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const dailyLimit = () => Number(process.env.AI_ACTIONS_PER_DAY ?? 30);

/** AI actions (words only). Output is `generated`, validated against the stored inputs, and saved with the exact input used. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class AiActionsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(SUMMARY_LLM) private readonly llm: SummaryLlm) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  private async guard(db: Db, projectId: string) {
    if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
    if (!this.llm.call) throw new HttpException({ code: "ai_not_configured", message: "AI writing is not set up yet. It needs an Anthropic key." }, 503);
    const used = (await db.query("SELECT count(*)::int n FROM ai_outputs WHERE created_at > now() - interval '24 hours'")).rows[0].n;
    if (used >= dailyLimit()) throw new HttpException({ code: "rate_limited", message: `You have used today's ${dailyLimit()} AI suggestions. Try again tomorrow.` }, 429);
  }
  private async save(db: Db, t: TenantCtx, userId: string, projectId: string, kind: string, subject: string | null, input: unknown, output: unknown) {
    return (await db.query("INSERT INTO ai_outputs (org_id, project_id, kind, subject, input, output, model, version, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at",
      [t.orgId, projectId, kind, subject, JSON.stringify(input), JSON.stringify(output), this.llm.model, AI_ACTIONS_VERSION, userId])).rows[0];
  }

  /** Long-tail ideas grouped by theme, from the tracked keywords and the site's own Search Console queries. */
  @Post("projects/:projectId/ai/long-tail")
  @Roles(...WRITE)
  longTail(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const seeds = (await db.query<{ text: string }>("SELECT DISTINCT k.text FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 LIMIT 30", [projectId])).rows.map((r) => r.text);
      const queries = (await db.query<{ q: string }>("SELECT DISTINCT value->>'query' q FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' LIMIT 30", [projectId])).rows.map((r) => r.q);
      if (seeds.length + queries.length === 0) throw new BadRequestException("Add tracked keywords or connect Search Console first, so there is something to build ideas from.");
      let groups;
      try { groups = parseLongTail(await this.llm.call!(longTailPrompt(seeds, queries)), [...seeds, ...queries]); }
      catch { throw new HttpException({ code: "ai_unavailable", message: "The AI service did not give a usable answer. Please try again." }, 502); }
      const row = await this.save(db, t, userId, projectId, "long_tail", null, { seeds, queries }, groups);
      return { id: row.id, infoClass: "generated", model: this.llm.model, evidence: { seeds, queries }, groups };
    });
  }

  /** Which angles the stored top 10 for a keyword cover; coverage is computed here, not by the model. */
  @Post("projects/:projectId/ai/serp-angles")
  @Roles(...WRITE)
  serpAngles(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string }) {
    const keyword = body?.keyword?.trim();
    if (!keyword || keyword.length > 200) throw new BadRequestException("keyword required");
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const row = (await db.query<{ value: { items?: { rank: number; url: string; title?: string; domain?: string; type?: string }[] } }>(
        "SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT 1", [projectId, keyword])).rows[0];
      const items: SerpItemIn[] = (row?.value?.items ?? []).filter((i) => (i.type ?? "organic") === "organic" && i.rank <= 10).map((i) => ({ rank: i.rank, url: i.url, title: i.title, domain: i.domain }));
      if (items.length < 3) throw new BadRequestException("There are no stored search results for this keyword yet. Run rank tracking for it first.");
      let angles;
      try { angles = parseAngles(await this.llm.call!(serpPrompt(keyword, items)), items); }
      catch { throw new HttpException({ code: "ai_unavailable", message: "The AI service did not give a usable answer. Please try again." }, 502); }
      const saved = await this.save(db, t, userId, projectId, "serp_angles", keyword, { results: items }, angles);
      return { id: saved.id, infoClass: "generated", model: this.llm.model, keyword, evidence: { results: items }, angles };
    });
  }

  /** Reads up to 20 not-yet-analysed answers that mention the brand and stores how each describes it. Descriptors are verbatim phrases from the answer. */
  @Post("projects/:projectId/ai/perception")
  @Roles(...WRITE)
  perceive(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const usedToday = (await db.query("SELECT count(*)::int n FROM ai_perceptions WHERE created_at > now() - interval '24 hours'")).rows[0].n;
      if (usedToday >= 100) throw new HttpException({ code: "rate_limited", message: "You have analysed 100 answers today. Try again tomorrow." }, 429);
      const todo = (await db.query<{ id: string; answer_text: string; brand: string | null }>(
        `SELECT a.id, a.answer_text, (SELECT alias FROM brand_aliases b WHERE b.cohort_id = a.cohort_id ORDER BY b.id LIMIT 1) AS brand
           FROM ai_answers a WHERE a.project_id = $1 AND a.status = 'ok' AND a.answer_text IS NOT NULL AND coalesce(a.corrected, a.extraction)->>'mentionsBrand' = 'true'
            AND NOT EXISTS (SELECT 1 FROM ai_perceptions p WHERE p.answer_id = a.id AND p.version = $2) ORDER BY a.observed_at DESC LIMIT 20`, [projectId, PERCEPTION_VERSION])).rows;
      let done = 0, failed = 0;
      for (const a of todo) {
        if (!a.brand) { failed++; continue; }
        try {
          const p = parsePerception(await this.llm.call!(perceptionPrompt(a.brand, a.answer_text)), a.answer_text);
          await db.query("INSERT INTO ai_perceptions (org_id, project_id, answer_id, perception, model, version) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (answer_id, version) DO NOTHING", [t.orgId, projectId, a.id, JSON.stringify(p), this.llm.model, PERCEPTION_VERSION]);
          done++;
        } catch { failed++; }
      }
      return { analysed: done, failed, remaining: Math.max(0, todo.length - done - failed) };
    });
  }

  /** Aggregated from stored perceptions only (no model call). One series per surface and method; interface and model_api are never merged. */
  @Get("projects/:projectId/ai/perception")
  perception(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const rows = (await db.query<{ surface: string; method: string; perception: Perception; model: string }>(
        "SELECT a.surface, a.method, p.perception, p.model FROM ai_perceptions p JOIN ai_answers a ON a.id = p.answer_id WHERE p.project_id = $1 AND p.version = $2", [projectId, PERCEPTION_VERSION])).rows;
      const groups = new Map<string, Perception[]>();
      for (const r of rows) { const k = `${r.surface}|${r.method}`; groups.set(k, [...(groups.get(k) ?? []), r.perception]); }
      return { infoClass: "generated", version: PERCEPTION_VERSION, series: rows.length ? [...groups].map(([k, v]) => ({ surface: k.split("|")[0], method: k.split("|")[1], ...aggregatePerception(v) })) : null };
    });
  }

  private async storedSerp(db: Db, projectId: string, keyword: string) {
    const row = (await db.query<{ value: { rank: number | null; url: string | null; items?: { type: string; rank: number; url: string; title?: string }[] } }>(
      "SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT 1", [projectId, keyword])).rows[0];
    const items = (row?.value?.items ?? []).filter((i) => i.type === "organic" && i.rank <= 10);
    if (items.length < 3) throw new BadRequestException("There are no stored search results for this keyword yet. Run rank tracking for it first.");
    return { items, ownUrl: row!.value.url };
  }
  private async ownPage(db: Db, projectId: string, url: string | null) {
    if (!url) return null;
    const r = (await db.query<{ title: string | null; h1: string[]; sig: { wordCount?: number } | null }>("SELECT p.title, p.h1, p.page_signals AS sig FROM crawl_pages p JOIN crawl_runs r ON r.id = p.crawl_run_id WHERE r.project_id = $1 AND p.url = $2 ORDER BY r.finished_at DESC NULLS LAST LIMIT 1", [projectId, url])).rows[0];
    return r ? { title: r.title, headings: r.h1, words: Number(r.sig?.wordCount ?? 0) } : null;
  }
  private async run<T>(db: Db, t: TenantCtx, userId: string, projectId: string, kind: string, subject: string, input: unknown, call: () => Promise<T>) {
    let out: T;
    try { out = await call(); } catch (e) { if (e instanceof BadRequestException) throw e; throw new HttpException({ code: "ai_unavailable", message: "The AI service did not give a usable answer. Please try again." }, 502); }
    const saved = await this.save(db, t, userId, projectId, kind, subject, input, out);
    // Brand voice (plan 2S): flags only, computed on the way out, never stored and never a rewrite.
    const vr = (await db.query("SELECT voice FROM brand_voice WHERE project_id = $1", [projectId])).rows[0];
    const voiceFlags = vr ? voiceFlagsFor(kind, out, parseVoice(vr.voice ?? EMPTY_VOICE)) : null;
    return { id: saved.id, infoClass: "generated", model: this.llm.model, subject, evidence: input, result: out, voiceFlags };
  }

  /** Content brief v2: built from the stored top results, their People Also Ask questions and the terms most titles share. With cluster (2-12 keywords of one topic cluster) the evidence of every member is merged into one brief. */
  @Post("projects/:projectId/ai/brief")
  @Roles(...WRITE)
  brief(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string; cluster?: string[] }) {
    const cluster = Array.isArray(body?.cluster) ? [...new Set(body.cluster.map((k) => String(k).trim()).filter(Boolean))] : [];
    if (cluster.length > 12 || cluster.some((k) => k.length > 200)) throw new BadRequestException("a cluster has at most 12 keywords");
    const keyword = body?.keyword?.trim() || cluster[0];
    if (!keyword || keyword.length > 200) throw new BadRequestException("keyword required");
    const members = cluster.length > 1 ? cluster : [keyword];
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const titles: string[] = [], paa = new Set<string>();
      let ownUrl: string | null = null;
      for (const m of members) {
        let s;
        try { s = await this.storedSerp(db, projectId, m); } catch (e) { if (members.length > 1 && m !== keyword) continue; throw e; }   // a cluster member without a stored result is left out, the lead keyword must have one
        if (m === keyword) ownUrl = s.ownUrl;
        titles.push(...s.items.map((i) => i.title ?? "").filter(Boolean));
        const all = (await db.query<{ items: { type: string; title?: string }[] | null }>("SELECT value->'items' AS items FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT 1", [projectId, m])).rows[0]?.items ?? [];
        for (const i of all) if (i.type === "people_also_ask" && i.title) paa.add(i.title.trim());
      }
      const uniqTitles = [...new Set(titles)].slice(0, 40);
      const sharedTerms = topicCoverage(keyword, uniqTitles, "").terms.map((x) => x.term);
      const own = await this.ownPage(db, projectId, ownUrl);
      const input = { titles: uniqTitles, paa: [...paa].slice(0, 12), sharedTerms, ownPage: own ? { title: own.title, headings: own.headings } : null, ...(members.length > 1 ? { cluster: members } : {}) };
      return this.run(db, t, userId, projectId, "brief", keyword, input, async () => parseBrief(await this.llm.call!(briefPrompt(keyword, input)), input));
    });
  }

  /** Five title and meta description options for one of your pages. Lengths are checked in code; the model's own length claims are ignored. */
  @Post("projects/:projectId/ai/title-meta")
  @Roles(...WRITE)
  titleMeta(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string; url?: string }) {
    const keyword = body?.keyword?.trim(), url = body?.url?.trim();
    if (!keyword || keyword.length > 200 || !url) throw new BadRequestException("keyword and page address required");
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const pg = (await db.query<{ title: string | null; h1: string[]; meta: string | null }>("SELECT p.title, p.h1, p.meta_description AS meta FROM crawl_pages p JOIN crawl_runs r ON r.id = p.crawl_run_id WHERE r.project_id = $1 AND p.url = $2 ORDER BY r.finished_at DESC NULLS LAST LIMIT 1", [projectId, url])).rows[0];
      if (!pg) throw new BadRequestException("That page was not found in your last crawl. Run a crawl first.");
      const page = { title: pg.title, h1: pg.h1, description: pg.meta };
      return this.run(db, t, userId, projectId, "title_meta", url, { keyword, page }, async () => { const r = parseTitleMeta(await this.llm.call!(titleMetaPrompt(keyword, page)), keyword); if (!r.length) throw new Error("no valid option"); return r; });
    });
  }

  /** Where one of your pages falls short of the terms most top titles share, with AI-written section ideas that may only use those missing terms. */
  @Post("projects/:projectId/ai/content-upgrade")
  @Roles(...WRITE)
  upgrade(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string }) {
    const keyword = body?.keyword?.trim();
    if (!keyword || keyword.length > 200) throw new BadRequestException("keyword required");
    return this.tx(t, async (db) => {
      await this.guard(db, projectId);
      const { items, ownUrl } = await this.storedSerp(db, projectId, keyword);
      const own = await this.ownPage(db, projectId, ownUrl);
      if (!own) throw new BadRequestException("Your page for this keyword was not found in the last crawl. Run a crawl first.");
      const cov = topicCoverage(keyword, items.map((i) => i.title ?? "").filter(Boolean), `${own.title ?? ""} ${own.headings.join(" ")}`);
      const missing = cov.terms.filter((x) => !x.covered).map((x) => x.term);
      if (!missing.length) throw new BadRequestException("Your page already covers the terms most top results share.");
      return this.run(db, t, userId, projectId, "content_upgrade", ownUrl!, { keyword, page: own, missingTerms: missing }, async () => parseUpgrades(await this.llm.call!(upgradePrompt(keyword, own, missing)), missing));
    });
  }

  @Get("projects/:projectId/ai/outputs")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("kind") kind?: string) {
    if (kind !== undefined && !["long_tail", "serp_angles", "brief", "title_meta", "content_upgrade"].includes(kind)) throw new BadRequestException("invalid kind");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT id, kind, subject, input, output, model, version, created_at FROM ai_outputs WHERE project_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY created_at DESC LIMIT 20", [projectId, kind ?? null])).rows;
    });
  }
}
