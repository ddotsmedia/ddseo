import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { REFRESH_VERSION, buildRefreshQueue, checkAnswerAgainstFacts, claimItems, decayItems, findDecay, rankLosses, type BrandFacts } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

/** Pages and claims to revisit: content decay, rank loss, claims in AI answers that contradict confirmed brand facts. Computed from stored observations; empty when inputs are missing. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class RefreshController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("projects/:projectId/refresh-queue")
  async queue(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const project = (await db.query("SELECT root_url FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0];
      if (!project) throw new NotFoundException("project not found");

      const recent = (await db.query("SELECT DISTINCT ON (subject_id) subject_id, value FROM observations WHERE project_id = $1 AND subject_type = 'url' AND source = 'gsc' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const base = (await db.query("SELECT DISTINCT ON (subject_id) value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_page_baseline' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows.map((r) => r.value as { page: string; window: "3m" | "6m"; window_days: number; clicks: number });
      const monthly = (b: { clicks: number; window_days: number }) => (b.clicks * 28) / b.window_days;
      const decay = findDecay(recent.map((r) => {
        const b3 = base.find((b) => b.page === r.subject_id && b.window === "3m"), b6 = base.find((b) => b.page === r.subject_id && b.window === "6m");
        return { page: r.subject_id as string, clicksRecent: Number(r.value.clicks), clicks3m: b3 ? monthly(b3) : null, clicks6m: b6 ? monthly(b6) : null };
      }));

      // Last two *successful* checks per keyword (failed checks carry no rank and are skipped, never read as a drop).
      const hist = (await db.query(
        `SELECT subject_id AS kw, array_agg(value->'rank' ORDER BY observed_at DESC) AS ranks, (array_agg(value->>'url' ORDER BY observed_at DESC))[1] AS url
           FROM (SELECT subject_id, value, observed_at, row_number() OVER (PARTITION BY subject_id ORDER BY observed_at DESC) rn FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok') x
          WHERE rn <= 2 GROUP BY subject_id HAVING count(*) = 2`, [projectId])).rows as { kw: string; ranks: (number | null)[]; url: string | null }[];
      const losses = rankLosses(hist.map((h) => ({ keyword: h.kw, latest: h.ranks[0] ?? null, previous: h.ranks[1] ?? null, url: h.url })));

      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as BrandFacts | undefined;
      const flags = facts ? (await db.query(
        `SELECT p.text AS prompt, a.surface, a.answer_text FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id
          WHERE a.project_id = $1 AND a.status = 'ok' AND a.observed_at > now() - interval '60 days'`, [projectId])).rows.flatMap((a) => checkAnswerAgainstFacts(a.answer_text as string, facts).map((f) => ({ prompt: a.prompt as string, surface: a.surface as string, ...f }))) : [];

      const items = buildRefreshQueue(decayItems(decay), losses, claimItems(flags, project.root_url));
      return { version: REFRESH_VERSION, info_class: "generated", note: "Candidates for review, derived from stored observations. Nothing is changed automatically.", count: items.length, items, inputs: { pagesWithClicks: recent.length, keywordsCompared: hist.length, brandFacts: !!facts } };
    }, this.pool);
  }
}
