import { BadRequestException, Controller, Get, Header, Inject, NotFoundException, Param, ParseUUIDPipe, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { GSC_REPORTS_VERSION, GSC_REPORT_KEYS, crawlStatsSection, discoverSection, linksSection, manualActionsSection, richResultsSection, sitemapsSection, sectionCsv, type GscReportKey, type ObsIn, type ReportSection } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const iso = (v: unknown): string => new Date(v as string).toISOString();

/** Search Console reports beyond performance (C7b). Stored observations only; no collector run here. Missing = no_data. */
@Controller("api/projects/:projectId")
@UseGuards(AuthGuard, TenantGuard)
export class SearchConsoleController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, projectId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return fn(db);
    }, this.pool);
  }

  private async sections(db: Db, projectId: string): Promise<ReportSection[]> {
    const obs = async (type: string, limit: number): Promise<ObsIn[]> => (await db.query<{ subject_type: string; subject_id: string; status: string; observed_at: Date; value: Record<string, unknown> | null }>(
      "SELECT subject_type, subject_id, status, observed_at, value FROM observations WHERE project_id = $1 AND subject_type = $2 ORDER BY observed_at DESC LIMIT $3", [projectId, type, limit])).rows
      .map((r) => ({ subjectType: r.subject_type, subjectId: r.subject_id, status: r.status, observedAt: iso(r.observed_at), value: r.value }));
    const discover = discoverSection(await obs("gsc_discover_day", 500));
    const sitemaps = sitemapsSection(await obs("gsc_sitemap", 500));
    const rich = richResultsSection(await obs("gsc_url_inspection", 2000));
    const run = (await db.query<{ id: string; finished_at: Date | null }>("SELECT id, finished_at FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
    const pages = run ? (await db.query<{ url: string; outlinks: string[] }>("SELECT url, outlinks FROM crawl_pages WHERE crawl_run_id = $1 AND fetch_status = 'ok' LIMIT 20000", [run.id])).rows : [];
    const links = linksSection(pages, run?.finished_at ? iso(run.finished_at) : null);
    const bot = (await db.query<{ subject_id: string; status: string; observed_at: Date; value: Record<string, unknown> | null }>(
      "SELECT subject_id, status, observed_at, value FROM observations WHERE project_id = $1 AND subject_type = 'bot_log_day' ORDER BY observed_at DESC LIMIT 2000", [projectId])).rows;
    const crawl = crawlStatsSection(bot.map((r) => ({ observedAt: iso(r.observed_at), subjectId: r.subject_id, status: r.status, value: r.value })));
    const checks = (await db.query<{ checkedOn: string; kind: string; status: string; note: string }>(
      "SELECT to_char(checked_on, 'YYYY-MM-DD') AS \"checkedOn\", kind, status, note FROM search_console_checks WHERE project_id = $1 ORDER BY checked_on DESC LIMIT 200", [projectId])).rows;
    const manual = manualActionsSection(checks);
    return [discover, sitemaps, links, rich, crawl, manual];
  }

  @Get("search-console/reports")
  reports(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => ({ version: GSC_REPORTS_VERSION, sections: await this.sections(db, projectId) }));
  }

  @Get("search-console/reports/csv") @Header("content-type", "text/csv; charset=utf-8")
  async csv(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("report") report?: string) {
    if (!GSC_REPORT_KEYS.includes(report as GscReportKey)) throw new BadRequestException("Unknown report.");
    return this.tx(t, projectId, async (db) => {
      const s = (await this.sections(db, projectId)).find((x) => x.key === report);
      if (!s) throw new NotFoundException("report not found");
      return sectionCsv(s);
    });
  }
}
