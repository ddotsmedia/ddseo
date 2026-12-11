import { BadRequestException, Body, ConflictException, ForbiddenException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from "@nestjs/common";
import { createOrganisation, withTenant } from "@ddseo/db";
import type pg from "pg";
import { assertWithinLimit, freeTierEnforced, planOf } from "./usage.js";
import { isAdminEmail } from "./admin.service.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

@Controller("api/health")
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  @Get()
  async health() {
    await this.pool.query("SELECT 1");
    return { ok: true };
  }
}

@Controller("api/orgs")
@UseGuards(AuthGuard)
export class OrgsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  /** Lists only the caller's orgs, via the user-scoped read policies (no tenant context needed). */
  @Get()
  async list(@UserId() userId: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const { rows } = await c.query("SELECT o.id, o.name, m.role FROM memberships m JOIN organisations o ON o.id = m.org_id WHERE m.user_id = $1 ORDER BY o.created_at", [userId]);
      await c.query("COMMIT");
      return rows;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  @Post()
  async create(@UserId() userId: string, @Body() body: { name?: string }) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    // Every workspace starts on the free plan, so one person cannot collect many free workspaces: a second unlicensed workspace needs a licence on the first (platform admins are exempt).
    if (freeTierEnforced() && !(await isAdminEmail(this.pool, ((await this.pool.query("SELECT email FROM users WHERE id = $1", [userId])).rows[0]?.email as string) ?? ""))) {
      const owned = (await this.pool.query("SELECT org_id FROM admin_member_index WHERE user_id = $1 AND role = 'owner'", [userId])).rows as { org_id: string }[];
      let freeOwned = 0;
      for (const o of owned) { const pl = await planOf(this.pool, o.org_id); if (pl.tier === "free" || pl.trial?.state === "active") freeOwned++; }
      if (freeOwned >= 1) throw new ForbiddenException({ statusCode: 403, code: "limit_reached", kind: "workspaces", used: freeOwned, limit: 1, tier: "free", upgrade: true, message: "The free plan includes one workspace. Add a licence key to your workspace to upgrade, or use the one you have." });
    }
    const id = await createOrganisation(name, {}, this.pool);
    await withTenant(id, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'owner')", [id, userId]), this.pool);
    return { id, name, role: "owner" };
  }
}

@Controller("api/projects")
@UseGuards(AuthGuard, TenantGuard)
export class ProjectsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get()
  list(@Tenant() t: TenantCtx) {
    return withTenant(t.orgId, async (db) => (await db.query("SELECT id, name, root_url, domain, is_demo, created_at FROM projects WHERE archived_at IS NULL ORDER BY created_at")).rows, this.pool);
  }

  @Post()
  @Roles("owner", "admin", "analyst")
  async create(@Tenant() t: TenantCtx, @Body() body: { name?: string; rootUrl?: string; country?: string; lang?: string }) {
    const name = body?.name?.trim();
    let url: URL;
    try { url = new URL(body?.rootUrl ?? ""); } catch { throw new BadRequestException("rootUrl must be a valid http(s) URL"); }
    if (!name || !/^https?:$/.test(url.protocol)) throw new BadRequestException("name and http(s) rootUrl required");
    const country = body?.country?.toUpperCase(); const lang = body?.lang?.toLowerCase();
    if ((country !== undefined && !/^[A-Z]{2}$/.test(country)) || (lang !== undefined && !/^[a-z]{2,3}$/.test(lang))) throw new BadRequestException("country must be 2 letters, lang 2-3 letters");
    const domain = url.hostname.toLowerCase().replace(/^www\./, "");
    await assertWithinLimit(this.pool, t.orgId, "projects", 1);
    return withTenant(t.orgId, async (db) => {
      const existing = async () => (await db.query("SELECT id, name FROM projects WHERE domain = $1 AND archived_at IS NULL", [domain])).rows[0];
      const dup = (e: { id: string; name: string } | undefined) => new ConflictException({ statusCode: 409, message: "Project for this domain already exists", domain, existingProjectId: e?.id ?? null, existingProjectName: e?.name ?? null });
      const found = await existing();
      if (found) throw dup(found);
      let p;
      try { p = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,$2,$3) RETURNING id, name, root_url, domain", [t.orgId, name, url.href])).rows[0]; }
      catch (e) { if ((e as { code?: string }).code === "23505") throw dup(await existing()); throw e; }
      if (country && lang) await db.query("INSERT INTO markets (org_id, project_id, country, lang, device) VALUES ($1,$2,$3,$4,'desktop')", [t.orgId, p.id, country, lang]);
      return p;
    }, this.pool);
  }

  @Get(":projectId")
  async get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const row = await withTenant(t.orgId, async (db) => (await db.query("SELECT id, name, root_url, domain, is_demo, archived_at, created_at FROM projects WHERE id = $1", [projectId])).rows[0], this.pool);
    if (!row) throw new NotFoundException("project not found");
    return row;
  }

  /** Rename only: the domain is fixed at creation (it keys crawl history and duplicate detection). */
  @Patch(":projectId")
  @Roles("owner", "admin", "analyst")
  async rename(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { name?: string }) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    const row = await withTenant(t.orgId, async (db) => (await db.query("UPDATE projects SET name = $2 WHERE id = $1 AND archived_at IS NULL RETURNING id, name, root_url, domain", [projectId, name])).rows[0], this.pool);
    if (!row) throw new NotFoundException("project not found or archived");
    return row;
  }

  /** Archive hides the project and frees its domain; data is kept. Owners and admins only. */
  @Post(":projectId/archive")
  @Roles("owner", "admin")
  @HttpCode(200)
  async archive(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const row = await withTenant(t.orgId, async (db) => (await db.query("UPDATE projects SET archived_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id", [projectId])).rows[0], this.pool);
    if (!row) throw new NotFoundException("project not found or already archived");
    return { id: row.id, archived: true };
  }
}
