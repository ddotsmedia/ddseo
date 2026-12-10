import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { EXPERIMENT_VERSION, analyseExperiment, splitGroup, type Unit } from "@ddseo/shared";
import { createHash } from "node:crypto";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Page-group split tests (Search Console clicks) and AEO/GEO prompt experiments (AI mention rate). Test/control groups are fixed at the start; results are evidence, not proof. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class ExperimentsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/experiments")
  @Roles(...WRITE)
  create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() b: { name?: string; kind?: string; hypothesis?: string; templateKey?: string; testItems?: string[]; controlItems?: string[]; startedOn?: string; minDays?: number }) {
    const name = b?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("Give the experiment a name (max 120 characters).");
    if (b.kind !== "seo_page_group" && b.kind !== "aeo_geo_prompts") throw new BadRequestException("Choose a page-group test or an AI-answer (AEO/GEO) test.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.startedOn ?? "") || new Date(b.startedOn!).getTime() > Date.now() + 86_400_000) throw new BadRequestException("Enter the date the change went live (not in the future), as YYYY-MM-DD.");
    const minDays = Math.min(90, Math.max(7, Number.isInteger(b.minDays) ? b.minDays! : 14));
    const metric = b.kind === "seo_page_group" ? "gsc_clicks" : "ai_mention_rate";
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      let test = (b.testItems ?? []).map(String), control = (b.controlItems ?? []).map(String);
      if ((!test.length || !control.length) && b.templateKey) {
        if (b.kind !== "seo_page_group") throw new BadRequestException("Choose the test and control prompts.");
        const urls = (await db.query<{ url: string }>("SELECT DISTINCT p.url FROM crawl_pages p JOIN crawl_runs r ON r.id = p.crawl_run_id WHERE r.project_id = $1 AND p.template_key = $2 AND p.fetch_status = 'ok' AND r.id = (SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1)", [projectId, b.templateKey])).rows.map((r) => r.url);
        ({ test, control } = splitGroup(urls, sha));
      }
      if (!test.length || !control.length) throw new BadRequestException("Both a test group and a control group are needed.");
      if (test.some((x) => control.includes(x))) throw new BadRequestException("An item cannot be in both the test and control group.");
      const row = (await db.query("INSERT INTO experiments (org_id, project_id, name, kind, metric, hypothesis, template_key, test_items, control_items, started_on, min_days, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id", [t.orgId, projectId, name, b.kind, metric, b.hypothesis?.slice(0, 500) ?? null, b.templateKey ?? null, test, control, b.startedOn, minDays, t.userId])).rows[0];
      return { id: row.id, test: test.length, control: control.length, metric };
    });
  }

  private async units(db: Db, projectId: string, e: { metric: string; started_on: string | Date; min_days: number }, items: string[]): Promise<Unit[]> {
    const start = new Date(e.started_on), after = new Date(start.getTime() + e.min_days * 86_400_000), endOfStart = new Date(start.getTime() + 86_400_000);
    if (e.metric === "gsc_clicks") {
      const rows = (await db.query<{ b: string | null; a: string | null }>(
        `SELECT (array_agg((value->>'clicks')::numeric ORDER BY observed_at DESC) FILTER (WHERE observed_at < $2))[1] AS b, (array_agg((value->>'clicks')::numeric ORDER BY observed_at DESC) FILTER (WHERE observed_at >= $3))[1] AS a
           FROM observations WHERE project_id = $1 AND subject_type = 'url' AND source = 'gsc' AND status = 'ok' AND subject_id = ANY($4) GROUP BY subject_id`, [projectId, endOfStart, after, items])).rows;
      return rows.filter((r) => r.b !== null && r.a !== null).map((r) => ({ before: Number(r.b), after: Number(r.a) }));
    }
    const rows = (await db.query<{ b: string | null; a: string | null }>(
      `SELECT avg((coalesce(a.corrected, a.extraction)->>'mentionsBrand' = 'true')::int) FILTER (WHERE a.observed_at < $2) AS b, avg((coalesce(a.corrected, a.extraction)->>'mentionsBrand' = 'true')::int) FILTER (WHERE a.observed_at >= $3) AS a
         FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id WHERE a.project_id = $1 AND a.status = 'ok' AND p.text = ANY($4) GROUP BY p.text`, [projectId, endOfStart, after, items])).rows;
    return rows.filter((r) => r.b !== null && r.a !== null).map((r) => ({ before: Number(r.b), after: Number(r.a) }));
  }

  @Get("projects/:projectId/experiments")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const exps = (await db.query("SELECT id, name, kind, metric, hypothesis, template_key, started_on, min_days, status, array_length(test_items,1) AS n_test, array_length(control_items,1) AS n_control, test_items, control_items FROM experiments WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50", [projectId])).rows;
      const out = [];
      for (const e of exps) {
        const sd = new Date(e.started_on); // pg date -> local midnight; compare calendar days in UTC so the server time zone cannot shift the count
        const elapsed = Math.floor((Date.now() - Date.UTC(sd.getFullYear(), sd.getMonth(), sd.getDate())) / 86_400_000);
        const result = analyseExperiment(await this.units(db, projectId, e, e.test_items), await this.units(db, projectId, e, e.control_items), { elapsedDays: elapsed, minDays: e.min_days });
        const { test_items, control_items, ...rest } = e; void test_items; void control_items;
        out.push({ ...rest, info_class: "derived", version: EXPERIMENT_VERSION, elapsedDays: elapsed, result });
      }
      return out;
    });
  }

  @Post("experiments/:id/conclude")
  @Roles(...WRITE)
  conclude(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const r = await db.query("UPDATE experiments SET status = 'concluded' WHERE id = $1 AND status = 'running' RETURNING id", [id]); if (!r.rows[0]) throw new NotFoundException("experiment not found or already concluded"); return { status: "concluded" }; });
  }
}
