import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { KPI_METRICS, kpiProgress, outcomeWindow, timeToImpact, TTI_METHODOLOGY, type KpiMetric } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

type Db = import("@ddseo/db").Db;
const WRITE = ["owner", "admin", "analyst"] as const;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Current value of a metric from stored observations only. null = no data (never 0). */
export async function currentMetric(db: Db, projectId: string, metric: KpiMetric): Promise<{ value: number | null; denominator?: number }> {
  switch (metric) {
    case "gsc_clicks_28d":
    case "gsc_impressions_28d": {
      const key = metric === "gsc_clicks_28d" ? "clicks" : "impressions";
      const r = (await db.query(`SELECT count(*)::int n, sum((value->>'${key}')::numeric) s FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' AND observed_at > now() - interval '28 days'`, [projectId])).rows[0];
      return { value: r.n > 0 ? Number(r.s) : null };
    }
    case "open_critical_high_findings": {
      const has = (await db.query("SELECT 1 FROM crawl_runs WHERE project_id = $1 AND status = 'completed' LIMIT 1", [projectId])).rows[0];
      if (!has) return { value: null };                                    // never crawled: unknown, not zero
      return { value: (await db.query("SELECT count(*)::int n FROM findings WHERE project_id = $1 AND state IN ('open','in_action') AND severity IN ('critical','high')", [projectId])).rows[0].n };
    }
    case "keywords_top10": {
      const rows = (await db.query("SELECT DISTINCT ON (subject_id) (value->>'rank')::int AS rank FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      return rows.length ? { value: rows.filter((r) => r.rank !== null && r.rank <= 10).length, denominator: rows.length } : { value: null };
    }
    case "ai_mention_rate": {
      const r = (await db.query("SELECT count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int m FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at > now() - interval '28 days'", [projectId])).rows[0];
      return r.n > 0 ? { value: r.m / r.n, denominator: r.n } : { value: null };
    }
  }
}

/** KPI targets with progress, and action outcomes. Outcomes are associations over time (before/after averages), never causal claims. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class KpiController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("kpi-metrics")
  metrics() { return Object.entries(KPI_METRICS).map(([key, m]) => ({ key, ...m })); }

  @Post("projects/:projectId/kpis")
  @Roles(...WRITE)
  async create(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { metric?: string; target?: number; dueDate?: string }) {
    const metric = body?.metric as KpiMetric;
    if (!(metric in KPI_METRICS)) throw new BadRequestException(`metric must be one of ${Object.keys(KPI_METRICS).join(", ")}`);
    const target = Number(body?.target);
    if (!Number.isFinite(target) || target < 0 || (KPI_METRICS[metric].unit === "rate" && target > 1)) throw new BadRequestException(KPI_METRICS[metric].unit === "rate" ? "target must be between 0 and 1" : "target must be a number of 0 or more");
    if (body?.dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) throw new BadRequestException("dueDate must be YYYY-MM-DD");
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const base = (await currentMetric(db, projectId, metric)).value;
      return (await db.query("INSERT INTO kpi_targets (org_id, project_id, metric, direction, target, baseline, due_date, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, metric, direction, target::float, baseline::float, baseline_at, due_date",
        [t.orgId, projectId, metric, KPI_METRICS[metric].direction, target, base, body?.dueDate ?? null, userId])).rows[0];
    }, this.pool);
  }

  @Get("projects/:projectId/kpis")
  async list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const rows = (await db.query("SELECT id, metric, direction, target::float, baseline::float, baseline_at, due_date::text FROM kpi_targets WHERE project_id = $1 AND archived_at IS NULL ORDER BY created_at", [projectId])).rows;
      const out = [];
      for (const r of rows) {
        const cur = await currentMetric(db, projectId, r.metric);
        out.push({ ...r, info_class: "observed", current: cur.value, denominator: cur.denominator ?? null, ...kpiProgress({ baseline: num(r.baseline), current: cur.value, target: r.target, direction: r.direction, dueDate: r.due_date }) });
      }
      return out;
    }, this.pool);
  }

  @Post("kpis/:id/archive")
  @Roles(...WRITE)
  @HttpCode(200)
  async archive(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await withTenant(t.orgId, async (db) => (await db.query("UPDATE kpi_targets SET archived_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id", [id])).rows[0], this.pool);
    if (!r) throw new NotFoundException("target not found");
    return { id, archived: true };
  }

  /** Verified actions with search clicks averaged before vs after the verification. Site-level clicks; the change is an association, not proven cause. */
  @Get("projects/:projectId/outcomes")
  async outcomes(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      const series = (await db.query("SELECT to_char(observed_at, 'YYYY-MM-DD') AS date, (value->>'clicks')::float AS value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' ORDER BY observed_at", [projectId])).rows as { date: string; value: number }[];
      const acts = (await db.query(
        `SELECT a.id, a.title, f.rule_id, max(v.checked_at) AS verified_at FROM actions a JOIN validations v ON v.action_id = a.id AND v.passed LEFT JOIN findings f ON f.id = a.finding_id
          WHERE a.project_id = $1 AND a.technical_status = 'verified' GROUP BY a.id, a.title, f.rule_id ORDER BY max(v.checked_at) DESC LIMIT 50`, [projectId])).rows;
      return acts.map((a) => ({ id: a.id, title: a.title, ruleId: a.rule_id, verifiedAt: a.verified_at, metric: "gsc_clicks", scope: "site", info_class: "connected", ...outcomeWindow(new Date(a.verified_at), series) }));
    }, this.pool);
  }

  /** Observed days from the verified fix to the first change in site clicks and in the median tracked-keyword rank. Observed, not a promise; not_enough_data when the series is too short. */
  @Get("actions/:id/time-to-impact")
  async timeToImpactFor(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => {
      const a = (await db.query("SELECT a.id, a.project_id, a.technical_status, (SELECT max(v.checked_at) FROM validations v WHERE v.action_id = a.id AND v.passed) AS verified_at FROM actions a WHERE a.id = $1", [id])).rows[0];
      if (!a) throw new NotFoundException("action not found");
      const base = { actionId: id, info_class: "observed", methodology: TTI_METHODOLOGY };
      if (a.technical_status !== "verified" || !a.verified_at) return { ...base, verifiedAt: null, metrics: [] };
      const clicks = (await db.query("SELECT to_char(observed_at, 'YYYY-MM-DD') AS date, (value->>'clicks')::float AS value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' ORDER BY observed_at", [a.project_id])).rows as { date: string; value: number }[];
      const rank = (await db.query("SELECT to_char(observed_at, 'YYYY-MM-DD') AS date, percentile_cont(0.5) WITHIN GROUP (ORDER BY (value->>'rank')::float) AS value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND value->>'rank' IS NOT NULL GROUP BY 1 ORDER BY 1", [a.project_id])).rows as { date: string; value: number }[];
      const v = new Date(a.verified_at);
      return { ...base, verifiedAt: a.verified_at, metrics: [
        { metric: "gsc_clicks", scope: "site", ...timeToImpact(v, clicks, { relative: 0.2, absolute: 3 }) },
        { metric: "median_keyword_rank", scope: "tracked keywords", ...timeToImpact(v, rank, { relative: 0, absolute: 2 }) },
      ] };
    }, this.pool);
  }
}
