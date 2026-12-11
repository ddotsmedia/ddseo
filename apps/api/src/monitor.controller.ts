import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Post, Put, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { MONITOR_PAGE_CAP, isOwnHost, monitorEventText, uptimeSummary } from "@ddseo/shared";
import type pg from "pg";
import { checkDaily, checkUptime, keyPages } from "./monitor.js";
import { P2_DEPS, type P2Deps } from "./p2deps.js";
import { RateLimiter, enforce } from "./ratelimit.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";
import { planOf } from "./usage.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const limiter = new RateLimiter();

/** Site change monitor + uptime. Pings only the project's own host; manual checks are rate limited; background checks follow DDSEO_SCHEDULERS (see main.ts). */
@Controller("api/projects/:projectId/monitor")
@UseGuards(AuthGuard, TenantGuard)
export class MonitorController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(P2_DEPS) private readonly deps: P2Deps = {}) {}

  private async project(t: TenantCtx, projectId: string) {
    const p = await withTenant(t.orgId, async (db) => (await db.query<{ id: string; name: string; domain: string; root_url: string }>("SELECT id, name, domain, root_url FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0], this.pool);
    if (!p) throw new NotFoundException("project not found");
    return p;
  }

  @Get()
  async get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const p = await this.project(t, projectId);
    const plan = await planOf(this.pool, t.orgId), cap = plan.tier === "free" ? MONITOR_PAGE_CAP.free : MONITOR_PAGE_CAP.growth;
    const m = await withTenant(t.orgId, async (db) => {
      const row = (await db.query("SELECT enabled, uptime_on, extra_pages, snapshot, ssl_expires_at, domain_expires_at, last_daily_at, last_uptime_at FROM site_monitors WHERE project_id = $1", [projectId])).rows[0];
      const events = (await db.query("SELECT id, url, kind, severity, detail, created_at FROM monitor_events WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50", [projectId])).rows;
      const checks = (await db.query("SELECT ok, ms, checked_at FROM uptime_checks WHERE project_id = $1 AND checked_at > now() - interval '30 days' ORDER BY checked_at DESC", [projectId])).rows;
      return { row, events, checks };
    }, this.pool);
    const now = new Date();
    return {
      enabled: !!m.row?.enabled, uptimeOn: m.row?.uptime_on ?? true, extraPages: m.row?.extra_pages ?? [], pageCap: cap, host: p.domain,
      pages: m.row ? Object.entries(m.row.snapshot as Record<string, { status: number | null; title: string | null; fetched: boolean }>).map(([url, s]) => ({ url, status: s.status, title: s.title, fetched: s.fetched })) : [],
      sslExpiresAt: m.row?.ssl_expires_at ?? null, domainExpiresAt: m.row?.domain_expires_at ?? null, lastDailyAt: m.row?.last_daily_at ?? null, lastUptimeAt: m.row?.last_uptime_at ?? null,
      uptime: { d7: uptimeSummary(m.checks, now, 7), d30: uptimeSummary(m.checks, now, 30) },
      events: m.events.map((e) => ({ id: e.id, url: e.url, kind: e.kind, severity: e.severity, created_at: e.created_at, text: { en: monitorEventText({ kind: e.kind, url: e.url, severity: e.severity, detail: e.detail }, "en"), ar: monitorEventText({ kind: e.kind, url: e.url, severity: e.severity, detail: e.detail }, "ar") } })),
      schedulers: (process.env.DDSEO_SCHEDULERS ?? "on").toLowerCase() !== "off",
    };
  }

  @Put()
  @Roles(...WRITE)
  async put(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { enabled?: boolean; uptimeOn?: boolean; extraPages?: string[] }) {
    const p = await this.project(t, projectId);
    for (const k of ["enabled", "uptimeOn"] as const) if (body?.[k] !== undefined && typeof body[k] !== "boolean") throw new BadRequestException(`${k} must be true or false`);
    let extra: string[] | undefined;
    if (body?.extraPages !== undefined) {
      if (!Array.isArray(body.extraPages) || body.extraPages.length > 5) throw new BadRequestException("Up to 5 extra pages.");
      extra = body.extraPages.map((u) => String(u).trim()).filter(Boolean);
      for (const u of extra) if (!isOwnHost(u, p.domain)) throw new BadRequestException(`${u} is not on ${p.domain}. Only pages of your own site can be monitored.`);
    }
    await withTenant(t.orgId, async (db) => {
      await db.query(
        `INSERT INTO site_monitors (org_id, project_id, enabled, uptime_on, extra_pages) VALUES ($1,$2,coalesce($3, true),coalesce($4, true),coalesce($5::jsonb, '[]'::jsonb))
         ON CONFLICT (project_id) DO UPDATE SET enabled = coalesce($3, site_monitors.enabled), uptime_on = coalesce($4, site_monitors.uptime_on), extra_pages = coalesce($5::jsonb, site_monitors.extra_pages)`,
        [t.orgId, projectId, body?.enabled ?? null, body?.uptimeOn ?? null, extra ? JSON.stringify(extra) : null]);
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'monitor.updated',$3,$4)", [t.orgId, t.userId, projectId, JSON.stringify({ enabled: body?.enabled, uptimeOn: body?.uptimeOn })]);
    }, this.pool);
    await this.pool.query("INSERT INTO sweep_index (kind, ref_id, org_id, project_id) VALUES ('monitor',$1,$2,$1) ON CONFLICT DO NOTHING", [projectId, t.orgId]);
    return this.get(t, projectId);
  }

  /** Run a check now. 6 manual checks per project per 10 minutes. */
  @Post("check")
  @Roles(...WRITE)
  @HttpCode(200)
  async check(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { mode?: string }) {
    await this.project(t, projectId);
    enforce(limiter, `monitor:${projectId}`, "manual", 6, 600_000);
    if (!(await withTenant(t.orgId, async (db) => (await db.query("SELECT 1 FROM site_monitors WHERE project_id = $1", [projectId])).rows[0], this.pool))) throw new BadRequestException("Turn the monitor on first.");
    if (body?.mode === "uptime") return { mode: "uptime", ...(await checkUptime(this.pool, t.orgId, projectId, this.deps)) };
    const r = await checkDaily(this.pool, t.orgId, projectId, { ...this.deps, gapMs: this.deps.gapMs ?? 300 });
    return { mode: "daily", ...r };
  }

  @Get("pages")
  async pages(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const p = await this.project(t, projectId);
    const plan = await planOf(this.pool, t.orgId), cap = plan.tier === "free" ? MONITOR_PAGE_CAP.free : MONITOR_PAGE_CAP.growth;
    const extra = await withTenant(t.orgId, async (db) => (await db.query<{ extra_pages: string[] }>("SELECT extra_pages FROM site_monitors WHERE project_id = $1", [projectId])).rows[0]?.extra_pages ?? [], this.pool);
    return { pages: await keyPages(this.pool, t.orgId, { project_id: projectId, extra_pages: extra, root_url: p.root_url, domain: p.domain }, cap) };
  }
}
