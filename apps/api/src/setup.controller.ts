import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const CONFIRMABLE = ["manual_actions", "security_issues", "sitemap_submitted"] as const;
const SEO_PLUGIN = /yoast|rank ?math|seopress|all in one seo|aioseo/i;

/** Setup checklist: every item is observed, connected or owner-confirmed with a date; nothing is inferred as done. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class SetupController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get("projects/:projectId/setup")
  async setup(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const conn = (await db.query<{ provider: string; status: string }>("SELECT provider, status FROM connectors WHERE project_id = $1 AND status <> 'revoked'", [projectId])).rows;
      const props = (await db.query<{ kind: string }>("SELECT kind FROM properties WHERE project_id = $1", [projectId])).rows.map((r) => r.kind);
      const googleOk = conn.some((c) => c.provider === "google" && c.status === "connected");
      const run = (await db.query<{ id: string; sitemap_urls: string[] }>("SELECT id, sitemap_urls FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
      const robots = (await db.query<{ status: string }>("SELECT status FROM observations WHERE project_id = $1 AND subject_type = 'ai_bot_access' ORDER BY observed_at DESC LIMIT 1", [projectId])).rows[0];
      const robotsErr = (await db.query("SELECT 1 FROM findings WHERE project_id = $1 AND rule_id = 'robots-txt-error' AND state IN ('open','in_action')", [projectId])).rows[0];
      const gen = run ? (await db.query<{ g: string; n: number }>(
        "SELECT page_signals->>'generator' AS g, count(*)::int AS n FROM crawl_pages WHERE crawl_run_id = $1 AND page_signals->>'generator' IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 5", [run.id])).rows : [];
      const confirmed = new Map((await db.query<{ item: string; confirmed_at: string; note: string | null }>("SELECT item, confirmed_at, note FROM setup_confirmations WHERE project_id = $1", [projectId])).rows.map((r) => [r.item, r]));

      // Traffic-drop reminder: last 7 ok GSC days vs the 7 before. Needs data on both sides; otherwise no claim.
      const days = (await db.query<{ d: string; clicks: string }>(
        "SELECT observed_at::date::text AS d, (value->>'clicks')::numeric AS clicks FROM observations WHERE project_id = $1 AND subject_type = 'gsc_site_day' AND status = 'ok' AND observed_at > now() - interval '14 days'", [projectId])).rows;
      const cut = Date.now() - 7 * 86_400_000;
      const recent = days.filter((r) => new Date(r.d).getTime() > cut), prev = days.filter((r) => new Date(r.d).getTime() <= cut);
      const sum = (a: typeof days) => a.reduce((s, r) => s + Number(r.clicks), 0);
      const drop = recent.length >= 5 && prev.length >= 5 && sum(prev) > 0 && sum(recent) < sum(prev) * 0.7
        ? { info_class: "connected", previous: sum(prev), recent: sum(recent) } : null;

      const owner = (item: (typeof CONFIRMABLE)[number]) => { const c = confirmed.get(item); return c ? { state: "confirmed", at: c.confirmed_at, note: c.note } : { state: "todo", at: null, note: null }; };
      const plugin = gen.find((g) => SEO_PLUGIN.test(g.g));
      return {
        items: [
          { key: "gsc", kind: "connected", state: googleOk && props.includes("gsc") ? "done" : googleOk ? "partial" : "todo" },
          { key: "ga4", kind: "connected", state: googleOk && props.includes("ga4") ? "done" : googleOk ? "partial" : "todo" },
          { key: "bing", kind: "connected", state: "todo" },
          { key: "sitemap_found", kind: "observed", state: !run ? "unknown" : run.sitemap_urls.length > 0 ? "done" : "todo", detail: run ? run.sitemap_urls.length : null },
          { key: "sitemap_submitted", kind: "owner", ...owner("sitemap_submitted") },
          { key: "robots", kind: "observed", state: robotsErr ? "todo" : robots?.status === "ok" ? "done" : "unknown" },
          { key: "seo_plugin", kind: "observed", state: !run ? "unknown" : plugin ? "done" : "todo", detail: plugin?.g ?? gen[0]?.g ?? null },
          { key: "manual_actions", kind: "owner", ...owner("manual_actions") },
          { key: "security_issues", kind: "owner", ...owner("security_issues") },
        ],
        trafficDrop: drop,
      };
    }, this.pool);
  }

  /** Not in the GSC API: the owner confirms with a date. */
  @Post("projects/:projectId/setup/:item/confirm")
  @Roles("owner", "admin", "analyst")
  async confirm(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("item") item: string, @Body() body: { note?: string }) {
    if (!(CONFIRMABLE as readonly string[]).includes(item)) throw new BadRequestException("unknown item");
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const note = typeof body?.note === "string" ? body.note.slice(0, 500) : null;
      return (await db.query(
        `INSERT INTO setup_confirmations (org_id, project_id, item, confirmed_by, note) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (project_id, item) DO UPDATE SET confirmed_by = EXCLUDED.confirmed_by, confirmed_at = now(), note = EXCLUDED.note RETURNING item, confirmed_at`,
        [t.orgId, projectId, item, userId, note])).rows[0];
    }, this.pool);
  }
}
