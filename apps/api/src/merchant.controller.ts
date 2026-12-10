import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { GOOGLE_SCOPES } from "@ddseo/providers";
import type pg from "pg";
import { TASK_QUEUE, type TaskQueue } from "./queue.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;

/** Google Merchant feed issues (customer-authorised). Needs a Google connection that granted the Merchant scope; sync runs in the worker. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class MerchantController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(TASK_QUEUE) private readonly tasks: TaskQueue) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/merchant/sync")
  @Roles(...WRITE)
  async sync(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { merchantId?: string }) {
    const merchantId = body?.merchantId?.trim() ?? "";
    if (!/^\d{4,20}$/.test(merchantId)) throw new BadRequestException("Enter your Merchant Center ID (digits only).");
    const conn = await this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      if ((await db.query("SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'merchant_status' AND observed_at > now() - interval '1 hour' LIMIT 1", [projectId])).rows[0]) throw new BadRequestException("The feed was checked a moment ago. Try again in an hour.");
      return (await db.query("SELECT id, scopes, status FROM connectors WHERE project_id = $1 AND provider = 'google' AND status IN ('connected','partial') AND $2 = ANY(scopes) ORDER BY created_at DESC LIMIT 1", [projectId, GOOGLE_SCOPES.merchant])).rows[0];
    });
    if (!conn) throw new BadRequestException("Connect Google with Merchant Center access first.");
    try { await this.tasks.enqueue({ orgId: t.orgId, projectId, kind: "merchant_sync", params: { connectorId: conn.id, merchantId }, dedupeKey: `merchant:${projectId}:${merchantId}:${new Date().toISOString().slice(0, 13)}` }); }
    catch { throw new ServiceUnavailableException("could not queue the sync"); }
    return { status: "queued" };
  }

  @Get("projects/:projectId/merchant")
  get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const r = (await db.query("SELECT subject_id AS merchant_id, status, value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'merchant_status' ORDER BY observed_at DESC LIMIT 1", [projectId])).rows[0];
      return { info_class: "connected", status: r ? { merchantId: r.merchant_id, state: r.status, observedAt: r.observed_at, ...(r.value ?? { products: null, disapproved: null, withIssues: null, issues: [] }) } : null };
    });
  }
}
