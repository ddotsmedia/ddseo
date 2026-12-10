import { Controller, Get, Header, Inject, NotFoundException, Param, ParseUUIDPipe, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { INDEXABILITY_BLOCKER_IDS } from "@ddseo/audit-rules";
import { ROADMAP_VERSION, buildRoadmap, checklistRows, rollingSeries, toCsv, type RoadmapFinding } from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { AuthGuard, PG_POOL, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

/** Dashboard extras: foundations-first roadmap, exportable technical checklist, rolling 28-day AI mention/citation view. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class DashboardController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private async findings(db: Db, projectId: string): Promise<RoadmapFinding[]> {
    if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
    return (await db.query<{ rule_id: string; severity: RoadmapFinding["severity"]; n: number; state: string; title: string | null }>(
      "SELECT rule_id, severity, affected_count AS n, state, evidence->>'title' AS title FROM findings WHERE project_id = $1", [projectId])).rows
      .map((r) => ({ ruleId: r.rule_id, title: r.title ?? r.rule_id, severity: r.severity, pages: r.n, state: r.state }));
  }

  @Get("projects/:projectId/roadmap")
  roadmap(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const hasCrawl = !!(await db.query("SELECT 1 FROM crawl_runs WHERE project_id = $1 AND status = 'completed' LIMIT 1", [projectId])).rows[0];
      const f = await this.findings(db, projectId);
      return { info_class: "observed", version: ROADMAP_VERSION, phases: hasCrawl ? buildRoadmap(f, new Set(INDEXABILITY_BLOCKER_IDS)) : null };
    });
  }

  /** Critical, high and medium findings as JSON, or as a CSV download with ?format=csv. */
  @Get("projects/:projectId/checklist")
  async checklist(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const rows = await this.tx(t, async (db) => checklistRows(await this.findings(db, projectId)));
    if (format === "csv") {
      res.setHeader("content-type", "text/csv; charset=utf-8");
      res.setHeader("content-disposition", 'attachment; filename="ddseo-technical-checklist.csv"');
      res.setHeader("x-content-type-options", "nosniff");
      return toCsv(rows);
    }
    return { info_class: "observed", rows };
  }

  /** Daily AI answer counts over the last N days (default 28) as mention and citation rates, one series per surface and method (never merged). */
  @Get("projects/:projectId/ai-rolling")
  rolling(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("days") daysRaw?: string) {
    const days = Math.min(90, Math.max(7, Number(daysRaw) || 28));
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const host = new URL(p.root_url).hostname.replace(/^www\./, "").toLowerCase();
      const rows = (await db.query<{ surface: string; method: string; day: string; answers: number; mentions: number; citations: number }>(
        `SELECT surface, method, to_char(observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS answers,
                count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int AS mentions,
                count(*) FILTER (WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(coalesce(corrected, extraction)->'citedDomains', '[]'::jsonb)) d WHERE lower(regexp_replace(d, '^www[.]', '')) = $2 OR lower(regexp_replace(d, '^www[.]', '')) LIKE '%.' || $2))::int AS citations
           FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at > now() - ($3 || ' days')::interval GROUP BY 1,2,3`, [projectId, host, String(days)])).rows;
      const groups = new Map<string, typeof rows>();
      for (const r of rows) groups.set(`${r.surface}|${r.method}`, [...(groups.get(`${r.surface}|${r.method}`) ?? []), r]);
      return { info_class: "observed", days, series: groups.size ? [...groups].map(([k, v]) => ({ surface: k.split("|")[0], method: k.split("|")[1], days: rollingSeries(v, days) })) : null };
    });
  }
}
void Header;
