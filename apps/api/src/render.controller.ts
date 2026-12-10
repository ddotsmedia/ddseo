import { BadRequestException, Body, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { RENDER_VERSION } from "@ddseo/shared";
import type pg from "pg";
import { TASK_QUEUE, type TaskQueue } from "./queue.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** Rendering pack: queue a render check for a page on the project's own site; read the latest results. Runs in the worker (real Chromium, SSRF-checked requests). */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class RenderController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(TASK_QUEUE) private readonly tasks: TaskQueue) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/render-checks")
  @Roles(...WRITE)
  async start(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { url?: string }) {
    let u: URL;
    try { u = new URL(String(body?.url ?? "")); } catch { throw new BadRequestException("Enter the full page address, for example https://example.com/page"); }
    if (!/^https?:$/.test(u.protocol)) throw new BadRequestException("Enter a web page address (http or https).");
    await this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(new URL(p.root_url).hostname), h = bare(u.hostname);
      if (h !== own && !h.endsWith(`.${own}`)) throw new BadRequestException("You can only check pages on your own site.");
      const today = (await db.query("SELECT count(*)::int n FROM observations WHERE project_id = $1 AND subject_type = 'render_check' AND observed_at > now() - interval '24 hours'", [projectId])).rows[0].n;
      if (today >= 10) throw new HttpException({ code: "rate_limited", message: "You have used today's 10 rendering checks. Try again tomorrow." }, 429);
    });
    u.hash = "";
    try { await this.tasks.enqueue({ orgId: t.orgId, projectId, kind: "render_check", params: { url: u.href }, dedupeKey: `render:${projectId}:${u.href}:${new Date().toISOString().slice(0, 10)}` }); }
    catch { throw new ServiceUnavailableException("could not queue the check"); }
    return { status: "queued", url: u.href };
  }

  @Get("projects/:projectId/render-checks")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const rows = (await db.query("SELECT DISTINCT ON (subject_id) subject_id AS url, status, value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'render_check' ORDER BY subject_id, observed_at DESC LIMIT 50", [projectId])).rows;
      return { info_class: "observed", version: RENDER_VERSION, checks: rows.length ? rows : null };
    });
  }
}
