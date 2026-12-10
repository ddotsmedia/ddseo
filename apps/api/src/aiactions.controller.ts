import { BadRequestException, Body, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { AI_ACTIONS_VERSION, longTailPrompt, parseAngles, parseLongTail, serpPrompt, type SerpItemIn } from "@ddseo/shared";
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

  @Get("projects/:projectId/ai/outputs")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("kind") kind?: string) {
    if (kind !== undefined && kind !== "long_tail" && kind !== "serp_angles") throw new BadRequestException("invalid kind");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT id, kind, subject, input, output, model, version, created_at FROM ai_outputs WHERE project_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY created_at DESC LIMIT 20", [projectId, kind ?? null])).rows;
    });
  }
}
