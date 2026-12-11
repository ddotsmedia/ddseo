import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, ForbiddenException, UseGuards } from "@nestjs/common";
import { createOrganisation, withTenant, type Db } from "@ddseo/db";
import { AGENCY_MAX_CLIENTS, AUDIT_TEXT, groupCrossIssues, licenceState, priorityScore, PRIORITY_VERSION, sharedFixGuide, validColour, validLogo, type CrossFindingRow, type PriorityComponents } from "@ddseo/shared";

import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export interface AgencyBrand { name: string; logo: string | null; colour: string }
/** Branding shown on client reports and share links: the agency's own, or the one of the agency a client workspace belongs to. null = plain DDSEO. */
export async function brandFor(pool: pg.Pool, orgId: string): Promise<AgencyBrand | null> {
  const src = (await pool.query<{ agency_org_id: string }>("SELECT agency_org_id FROM agency_link_index WHERE client_org_id = $1", [orgId])).rows[0]?.agency_org_id ?? orgId;
  const b = await withTenant(src, async (db) => (await db.query<{ display_name: string; logo_data: string | null; primary_colour: string }>("SELECT display_name, logo_data, primary_colour FROM agency_brand WHERE org_id = $1", [src])).rows[0], pool);
  return b ? { name: b.display_name, logo: b.logo_data, colour: b.primary_colour } : null;
}

/** Agency: client workspaces under one licence holder (each client is its own isolated workspace sharing the agency licence) and white-label branding. */
@Controller("api/agency")
@UseGuards(AuthGuard, TenantGuard)
export class AgencyController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  private async status(orgId: string) {
    const link = (await this.pool.query<{ agency_org_id: string }>("SELECT agency_org_id FROM agency_link_index WHERE client_org_id = $1", [orgId])).rows[0];
    const lic = (await this.pool.query("SELECT status, suspended, redeemed_at, expires_at FROM licences WHERE redeemed_org = $1 AND status = 'redeemed'", [orgId])).rows[0];
    return { clientOf: link?.agency_org_id ?? null, licensed: licenceState(lic).state === "active" };
  }

  @Get()
  async overview(@Tenant() t: TenantCtx) {
    const s = await this.status(t.orgId);
    const clients = s.clientOf ? [] : await this.tx(t, async (db) => (await db.query("SELECT id, client_org_id AS \"orgId\", name, created_at AS \"createdAt\" FROM agency_clients ORDER BY created_at")).rows);
    const brand = await this.tx(t, async (db) => (await db.query<{ display_name: string; logo_data: string | null; primary_colour: string }>("SELECT display_name, logo_data, primary_colour FROM agency_brand WHERE org_id = $1", [t.orgId])).rows[0]);
    return { eligible: s.licensed && !s.clientOf, clientOf: s.clientOf, max: AGENCY_MAX_CLIENTS, clients, brand: brand ? { name: brand.display_name, logo: brand.logo_data, colour: brand.primary_colour } : null, canManage: t.role === "owner" || t.role === "admin" };
  }

  /** New client workspace: its own organisation, the caller as owner, the agency licence's entitlements. */
  @Post("clients")
  @Roles("owner", "admin")
  async addClient(@Tenant() t: TenantCtx, @Body() body: { name?: string }) {
    const name = body?.name?.trim();
    if (!name || name.length > 120) throw new BadRequestException("name required (max 120 chars)");
    const s = await this.status(t.orgId);
    if (s.clientOf) throw new ForbiddenException("A client workspace cannot have clients of its own.");
    if (!s.licensed) throw new ForbiddenException({ statusCode: 403, code: "licence_required", message: "Client workspaces need an active licence on this workspace." });
    const n = Number((await this.tx(t, async (db) => (await db.query("SELECT count(*) AS n FROM agency_clients")).rows[0])).n);
    if (n >= AGENCY_MAX_CLIENTS) throw new ForbiddenException({ statusCode: 403, code: "limit_reached", kind: "clients", used: n, limit: AGENCY_MAX_CLIENTS, message: `An agency licence includes up to ${AGENCY_MAX_CLIENTS} client workspaces.` });
    const clientOrg = await createOrganisation(name, {}, this.pool);
    await withTenant(clientOrg, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'owner')", [clientOrg, t.userId]), this.pool);
    await this.pool.query("INSERT INTO agency_link_index (client_org_id, agency_org_id) VALUES ($1,$2)", [clientOrg, t.orgId]);
    const row = await this.tx(t, async (db) => (await db.query("INSERT INTO agency_clients (org_id, client_org_id, name, created_by) VALUES ($1,$2,$3,$4) RETURNING id, client_org_id AS \"orgId\", name", [t.orgId, clientOrg, name, t.userId])).rows[0]);
    return row;
  }

  /** Detach a client workspace: it becomes an ordinary free workspace and keeps its data. */
  @Post("clients/:id/detach")
  @Roles("owner")
  async detach(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const row = await this.tx(t, async (db) => (await db.query("DELETE FROM agency_clients WHERE id = $1 RETURNING client_org_id", [id])).rows[0]);
    if (!row) throw new NotFoundException("client not found");
    await this.pool.query("DELETE FROM agency_link_index WHERE client_org_id = $1 AND agency_org_id = $2", [row.client_org_id, t.orgId]);
    return { detached: true };
  }

  @Put("brand")
  @Roles("owner", "admin")
  async setBrand(@Tenant() t: TenantCtx, @Body() body: { name?: string; logo?: string | null; colour?: string }) {
    const s = await this.status(t.orgId);
    if (s.clientOf) throw new ForbiddenException("Branding is set by the agency workspace.");
    if (!s.licensed) throw new ForbiddenException({ statusCode: 403, code: "licence_required", message: "White-label branding needs an active licence." });
    const name = body?.name?.trim();
    if (!name || name.length > 80) throw new BadRequestException("name required (max 80 chars)");
    const colour = body?.colour ?? "#0f766e";
    if (!validColour(colour)) throw new BadRequestException("colour must look like #0f766e");
    const logo = body?.logo === undefined || body.logo === null || body.logo === "" ? null : body.logo;
    if (logo !== null && !validLogo(logo)) throw new BadRequestException("logo must be a png, jpeg or webp image under 150 KB");
    await this.tx(t, (db) => db.query(
      `INSERT INTO agency_brand (org_id, display_name, logo_data, primary_colour) VALUES ($1,$2,$3,$4)
       ON CONFLICT (org_id) DO UPDATE SET display_name = EXCLUDED.display_name, logo_data = EXCLUDED.logo_data, primary_colour = EXCLUDED.primary_colour, updated_at = now()`, [t.orgId, name, logo, colour]));
    return { name, logo, colour };
  }

  // ---- C4b: cross-client issues (read through the directory function only; writes go through each client's own withTenant)
  private async crossRows(t: TenantCtx): Promise<CrossFindingRow[]> {
    return (await this.pool.query<CrossFindingRow>("SELECT * FROM agency_cross_findings($1, $2)", [t.userId, t.orgId])).rows;
  }

  @Get("cross-issues")
  async crossIssues(@Tenant() t: TenantCtx, @Query("lang") l?: string) {
    const lang = l === "ar" ? "ar" : "en";
    const s = await this.status(t.orgId);
    if (s.clientOf || !(t.role === "owner" || t.role === "admin")) return { eligible: false, issues: [] };
    const issues = groupCrossIssues(await this.crossRows(t)).map((g) => ({ ...g, guide: sharedFixGuide(g.ruleId, AUDIT_TEXT, lang), title: AUDIT_TEXT[g.ruleId]?.[lang] ?? g.title }));
    return { eligible: s.licensed, issues };
  }

  /** One action per selected client workspace for the same issue. Each action is written through that client's own tenant context. */
  @Post("cross-issues/actions")
  @Roles("owner", "admin")
  async bulkCreate(@Tenant() t: TenantCtx, @Body() body: { ruleId?: string; templateKey?: string | null; clientOrgIds?: string[]; title?: string }) {
    const ids = body?.clientOrgIds;
    if (!body?.ruleId || typeof body.ruleId !== "string" || !Array.isArray(ids) || !ids.length || ids.length > AGENCY_MAX_CLIENTS || ids.some((i) => typeof i !== "string" || !/^[0-9a-f-]{36}$/i.test(i))) throw new BadRequestException(`ruleId and 1-${AGENCY_MAX_CLIENTS} clientOrgIds required`);
    const s = await this.status(t.orgId);
    if (s.clientOf) throw new ForbiddenException("Client workspaces cannot bulk-create actions.");
    if (!s.licensed) throw new ForbiddenException({ statusCode: 403, code: "licence_required", message: "Cross-client actions need an active licence on this workspace." });
    const tk = body.templateKey ?? null;
    const rows = (await this.crossRows(t)).filter((r) => r.rule_id === body.ruleId && (r.template_key ?? null) === tk);
    const allowed = new Set(rows.map((r) => r.client_org_id));
    const foreign = ids.filter((i) => !allowed.has(i));
    if (foreign.length) throw new NotFoundException({ statusCode: 404, message: "Some workspaces are not clients of this agency or do not have this issue.", clientOrgIds: foreign });
    const title = (body.title?.trim() || rows[0]!.title || body.ruleId).slice(0, 200);
    type R = { orgId: string; status: "created" | "skipped"; reason?: string; actionId?: string };
    const results: R[] = [];
    for (const orgId of [...new Set(ids)]) {
      const f = rows.find((r) => r.client_org_id === orgId)!;
      const susp = (await this.pool.query("SELECT suspended FROM workspace_overrides WHERE org_id = $1", [orgId])).rows[0]?.suspended;
      if (susp) { results.push({ orgId, status: "skipped", reason: "workspace_suspended" }); continue; }
      results.push(await withTenant<R>(orgId, async (db) => {
        const role = (await db.query<{ role: string }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [orgId, t.userId])).rows[0]?.role;
        if (!role || !["owner", "admin", "analyst"].includes(role)) return { orgId, status: "skipped", reason: "no_write_access" };
        const fin = (await db.query("SELECT id, severity, affected_count, detection_confidence, state FROM findings WHERE id = $1 AND project_id = $2", [f.finding_id, f.project_id])).rows[0];
        if (!fin || !["open", "in_action"].includes(fin.state)) return { orgId, status: "skipped", reason: "finding_closed" };
        if ((await db.query("SELECT 1 FROM actions WHERE finding_id = $1 AND technical_status <> 'verified'", [fin.id])).rows[0]) return { orgId, status: "skipped", reason: "action_exists" };
        const urg: Record<string, number> = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 };
        const c: PriorityComponents = { businessRelevance: 0.5, affectedScope: Math.min(1, fin.affected_count / 100), evidenceConfidence: Number(fin.detection_confidence), urgency: urg[fin.severity] ?? 0.5, effort: 0.5 };
        const meta = { version: PRIORITY_VERSION, ...c, defaulted: ["businessRelevance"], source: "agency_bulk" };
        const a = (await db.query<{ id: string }>("INSERT INTO actions (org_id, project_id, finding_id, title, effort, priority_components, priority_score) VALUES ($1,$2,$3,$4,'m',$5,$6) RETURNING id", [orgId, f.project_id, fin.id, title, JSON.stringify(meta), priorityScore(c)])).rows[0]!;
        await db.query("UPDATE findings SET state = 'in_action' WHERE id = $1 AND state = 'open'", [fin.id]);
        await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'agency.bulk_action',$3,$4)", [orgId, t.userId, a.id, JSON.stringify({ agencyOrg: t.orgId, ruleId: body.ruleId })]);
        return { orgId, status: "created", actionId: a.id };
      }, this.pool));
    }
    await this.tx(t, (db) => db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'agency.bulk_create_actions',$3,$4)", [t.orgId, t.userId, body.ruleId, JSON.stringify({ templateKey: tk, results })]));
    return { created: results.filter((x) => x.status === "created").length, results };
  }
}
