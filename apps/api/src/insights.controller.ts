import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { aeoVisibility, bofuGaps, clusterBySerpOverlap, competitorIntel, findCannibalisation, findDecay, paaQuestions, paidOrganicOverlap, topTenShare, zeroClickExposure, type SerpEvidenceItem } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const QUESTION = /^(how|what|why|when|where|who|which|is|are|can|does|do|should|will|ما|ماذا|كيف|لماذا|متى|أين|هل|من)(?:\s|$)/i;

/** Search insights computed from stored observations only (no provider calls). Every block is null/empty when its inputs are missing. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class InsightsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("projects/:projectId/search-insights")
  async insights(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const project = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!project) throw new NotFoundException("project not found");
      const host = new URL(project.root_url).hostname.replace(/^www\./, "");
      const competitors = (await db.query("SELECT domain FROM competitors WHERE project_id = $1", [projectId])).rows.map((r) => r.domain as string);

      const ranks = (await db.query<{ kw: string; value: { rank: number | null; url: string | null; items: SerpEvidenceItem[] } }>(
        `SELECT DISTINCT ON (subject_id) subject_id AS kw, value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC`, [projectId])).rows;
      const serps = ranks.map((r) => ({ keyword: r.kw, items: r.value.items ?? [] }));

      const qp = (await db.query<{ value: { query: string; page: string; clicks: number; impressions: number } }>(
        `SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page')`, [projectId])).rows.map((r) => r.value);

      // keyword -> target URL: the GSC page with most impressions for that query, else the URL our rank check found.
      const best = new Map<string, { page: string; impressions: number }>();
      for (const r of qp) if (!best.has(r.query) || r.impressions > best.get(r.query)!.impressions) best.set(r.query, { page: r.page, impressions: r.impressions });
      const mapping = ranks.map((r) => ({ keyword: r.kw, targetUrl: best.get(r.kw)?.page ?? r.value.url ?? null, source: best.has(r.kw) ? "gsc" : r.value.url ? "serp" : null }));

      const perQuery = new Map<string, { query: string; impressions: number; clicks: number }>();
      for (const r of qp) { const q = perQuery.get(r.query) ?? { query: r.query, impressions: 0, clicks: 0 }; q.impressions += r.impressions; q.clicks += r.clicks; perQuery.set(r.query, q); }

      const recent = (await db.query<{ subject_id: string; value: { clicks: number } }>(
        `SELECT DISTINCT ON (subject_id) subject_id, value FROM observations WHERE project_id = $1 AND subject_type = 'url' AND source = 'gsc' AND status = 'ok' ORDER BY subject_id, observed_at DESC`, [projectId])).rows;
      const base = (await db.query<{ value: { page: string; window: "3m" | "6m"; window_days: number; clicks: number } }>(
        `SELECT DISTINCT ON (subject_id) value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_page_baseline' AND status = 'ok' ORDER BY subject_id, observed_at DESC`, [projectId])).rows.map((r) => r.value);
      const monthly = (b: { clicks: number; window_days: number }) => (b.clicks * 28) / b.window_days;
      const decay = findDecay(recent.map((r) => {
        const b3 = base.find((b) => b.page === r.subject_id && b.window === "3m"), b6 = base.find((b) => b.page === r.subject_id && b.window === "6m");
        return { page: r.subject_id, clicksRecent: Number(r.value.clicks), clicks3m: b3 ? monthly(b3) : null, clicks6m: b6 ? monthly(b6) : null };
      }));

      const questionSerps = serps.filter((s) => QUESTION.test(s.keyword)).map((s) => ({ question: s.keyword, items: s.items }));
      return {
        keywordsTracked: ranks.length,
        clusters: serps.length ? clusterBySerpOverlap(serps.map((s) => ({ keyword: s.keyword, urls: s.items.filter((i) => i.type === "organic").map((i) => i.url) }))) : [],
        mapping,
        cannibalisation: findCannibalisation(qp),
        decay,
        aeo: questionSerps.length ? { info_class: "observed", ...aeoVisibility(questionSerps, host), paaQuestions: paaQuestions(questionSerps) } : null,
        zeroClick: serps.length && perQuery.size ? zeroClickExposure([...perQuery.values()], new Map(serps.map((s) => [s.keyword, s.items]))) : [],
        topTenShare: serps.length ? topTenShare(serps, { owned: host, competitors }) : null,
        competitors: serps.length && competitors.length ? competitorIntel(serps, { owned: host, competitors }) : null,
        bofuGaps: bofuGaps(ranks.map((r) => ({ keyword: r.kw, checked: true, ownRank: r.value.rank }))),
        paidOrganicOverlap: [...new Set(serps.flatMap((s) => paidOrganicOverlap(s.items)))].sort(),
      };
    }, this.pool);
  }
}
