import { BadRequestException, Body, Controller, Get, Headers, Inject, Post, UnauthorizedException } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { canTransition, dueForDelivery, valueHash, type ChangeStatus } from "@ddseo/shared";
import { createHash } from "node:crypto";
import type pg from "pg";
import { PG_POOL } from "./tenant.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Agent-facing endpoints (bearer token, no session). Agents PULL what is approved, check the live value's hash, apply it on their own side, and report back. */
@Controller("api/delivery")
export class DeliveryController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  private async auth(header: string | undefined, fn: (db: Db, ctx: { orgId: string; projectId: string; channel: string; tokenId: string }) => Promise<unknown>) {
    const token = /^Bearer (ddl_([0-9a-f-]{36})_[0-9a-f]{48})$/.exec(header ?? "");
    if (!token) throw new UnauthorizedException("A delivery token is required.");
    const orgId = token[2]!;
    return withTenant(orgId, async (db) => {
      const row = (await db.query("SELECT id, project_id, channel FROM delivery_tokens WHERE token_hash = $1 AND revoked_at IS NULL", [sha(token[1]!)])).rows[0];
      if (!row) throw new UnauthorizedException("This delivery token is not valid.");
      await db.query("UPDATE delivery_tokens SET last_used_at = now() WHERE id = $1", [row.id]);
      return fn(db, { orgId, projectId: row.project_id, channel: row.channel, tokenId: row.id });
    }, this.pool);
  }
  private async audit(db: Db, orgId: string, action: string, id: string, detail: object) {
    await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,'agent',$2,$3,$4)", [orgId, action, id, JSON.stringify(detail)]);
  }

  @Get("manifest")
  manifest(@Headers("authorization") h?: string) {
    return this.auth(h, async (db, ctx) => {
      const rows = (await db.query("SELECT id, field, target_url, status, scheduled_for, proposed, base_hash, base_value, applied_hash FROM change_requests WHERE project_id = $1 AND channel = $2 AND status IN ('approved','scheduled','delivered','rollback_requested') ORDER BY created_at", [ctx.projectId, ctx.channel])).rows;
      const due = rows.filter((r) => dueForDelivery(r));
      for (const r of due) if (r.status === "approved" || r.status === "scheduled") {
        if (canTransition(r.status as ChangeStatus, "delivered")) { await db.query("UPDATE change_requests SET status = 'delivered', version = version + 1 WHERE id = $1", [r.id]); await this.audit(db, ctx.orgId, "change.delivered", r.id, {}); }
      }
      return { generatedAt: new Date().toISOString(), changes: due.map((r) => r.status === "rollback_requested"
        ? { id: r.id, op: "restore", field: r.field, url: r.target_url, value: r.base_value, expectCurrentHash: r.applied_hash }
        : { id: r.id, op: "set", field: r.field, url: r.target_url, value: r.proposed.value, expectCurrentHash: r.base_hash }) };
    });
  }

  /** result: applied | conflict (live value did not match expectCurrentHash, nothing was changed) | rolled_back | rollback_conflict | error */
  @Post("ack")
  ack(@Headers("authorization") h: string | undefined, @Body() body: { changeId?: string; result?: string; currentValue?: string | null }) {
    const id = body?.changeId, result = body?.result;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !["applied", "conflict", "rolled_back", "rollback_conflict", "error"].includes(String(result))) throw new BadRequestException("changeId and a valid result are required.");
    return this.auth(h, async (db, ctx) => {
      const c = (await db.query("SELECT id, status, proposed, project_id FROM change_requests WHERE id = $1 AND project_id = $2", [id, ctx.projectId])).rows[0];
      if (!c) throw new BadRequestException("Unknown change.");
      const status = c.status as ChangeStatus;
      const to: ChangeStatus | null = result === "applied" ? "applied" : result === "conflict" ? "conflict" : result === "rolled_back" ? "rolled_back" : result === "rollback_conflict" ? "rollback_conflict" : null;
      if (!to) { await this.audit(db, ctx.orgId, "change.agent_error", id, { status }); return { status }; }
      if (!canTransition(status, to)) throw new BadRequestException(`The change is ${status}, so "${result}" does not apply.`);
      await db.query("UPDATE change_requests SET status = $2, version = version + 1, applied_at = CASE WHEN $2 = 'applied' THEN now() ELSE applied_at END, applied_hash = CASE WHEN $2 = 'applied' THEN $3 ELSE applied_hash END, evidence = coalesce($4::jsonb, evidence) WHERE id = $1",
        [id, to, to === "applied" ? valueHash(c.proposed.value) : null, body.currentValue !== undefined ? JSON.stringify({ agentSawValue: body.currentValue }) : null]);
      await this.audit(db, ctx.orgId, `change.${to}`, id, { channel: ctx.channel });
      return { status: to };
    });
  }
}
