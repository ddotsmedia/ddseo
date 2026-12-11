import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { clusterBySerpOverlap, findCannibalisation, isOwnDomain, type QueryPageRow, type StoredItem } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;

/** Keyword map (plan 2Z K5): topic clusters from stored Google SERP overlap, keyword -> page map, cannibalisation. Everything is derived from stored checks and Search Console data; nothing is guessed. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class KeywordMapController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("projects/:projectId/keyword-map")
  async map(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const project = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!project) throw new NotFoundException("project not found");
      const own = new URL(project.root_url).hostname.replace(/^www\./, "");
      const ranks = (await db.query<{ kw: string; value: { rank: number | null; url: string | null; items?: StoredItem[] } }>(
        "SELECT DISTINCT ON (subject_id) subject_id AS kw, value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const serps = ranks.map((r) => ({ keyword: r.kw, items: (r.value.items ?? []).filter((i) => i.type === "organic" && i.url) }));
      const clusters = clusterBySerpOverlap(serps.map((s) => ({ keyword: s.keyword, urls: s.items.map((i) => i.url!) }))).map((c, n) => ({ id: n + 1, ...c, size: c.keywords.length }));
      const qp = (await db.query<{ value: QueryPageRow }>(
        "SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page')", [projectId])).rows.map((r) => r.value);
      const best = new Map<string, { page: string; impressions: number }>();
      for (const r of qp) if (!best.has(r.query) || r.impressions > best.get(r.query)!.impressions) best.set(r.query, { page: r.page, impressions: r.impressions });
      const manual = new Map((await db.query<{ keyword: string; page_url: string }>("SELECT keyword, page_url FROM keyword_page_map WHERE project_id = $1", [projectId])).rows.map((r) => [r.keyword, r.page_url]));
      const mapping = ranks.map((r) => {
        const m = manual.get(r.kw);
        return { keyword: r.kw, rank: r.value.rank, targetUrl: m ?? best.get(r.kw)?.page ?? r.value.url ?? null, source: m ? "manual" : best.has(r.kw) ? "gsc" : r.value.url ? "serp" : null };
      });
      // Cannibalisation from the stored SERP: two or more of YOUR pages in the top 10 for one keyword. GSC: two or more of your pages earning impressions for one query.
      const serpCannibal = serps.map((s) => ({ keyword: s.keyword, pages: [...new Set(s.items.filter((i) => i.domain && isOwnDomain(i.domain, own)).map((i) => i.url!))] })).filter((x) => x.pages.length > 1);
      return {
        infoClass: "observed", method: "SERP overlap of stored top-10 results (3 or more shared pages joins a cluster)",
        keywordsChecked: ranks.length, clusters, mapping,
        cannibalisation: { serp: serpCannibal, searchConsole: findCannibalisation(qp) },
        manual: [...manual].map(([keyword, pageUrl]) => ({ keyword, pageUrl })),
      };
    }, this.pool);
  }

  /** Pin a keyword to the page that should rank for it (overrides the Search Console / SERP guess). */
  @Post("projects/:projectId/keyword-map")
  @Roles(...WRITE)
  async pin(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string; pageUrl?: string }) {
    const keyword = body?.keyword?.trim(), pageUrl = body?.pageUrl?.trim();
    if (!keyword || keyword.length > 200 || !pageUrl || pageUrl.length > 2000) throw new BadRequestException("keyword and page address required");
    try { const u = new URL(pageUrl); if (!/^https?:$/.test(u.protocol)) throw new Error("x"); } catch { throw new BadRequestException("page address must be a full http(s) address"); }
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query("INSERT INTO keyword_page_map (org_id, project_id, keyword, page_url) VALUES ($1,$2,$3,$4) ON CONFLICT (project_id, keyword) DO UPDATE SET page_url = EXCLUDED.page_url", [t.orgId, projectId, keyword, pageUrl]);
      return { keyword, pageUrl };
    }, this.pool);
  }

  @Post("projects/:projectId/keyword-map/remove")
  @Roles(...WRITE)
  async unpin(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { keyword?: string }) {
    const keyword = body?.keyword?.trim();
    if (!keyword) throw new BadRequestException("keyword required");
    return withTenant(t.orgId, async (db) => ({ removed: (await db.query("DELETE FROM keyword_page_map WHERE project_id = $1 AND keyword = $2", [projectId, keyword])).rowCount ?? 0 }), this.pool);
  }
}
