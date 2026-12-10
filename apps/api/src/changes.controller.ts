import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { guardedFetch } from "@ddseo/crawler";
import { CHANGES_VERSION, FIELD_FOR_KIND, buildOrganizationJsonLd, canTransition, fieldPresent, normaliseValue, previewDiff, valueHash, type BrandFacts, type ChangeChannel, type ChangeField, type ChangeKind, type ChangeStatus } from "@ddseo/shared";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { PROFILE_GUARD, type ProfileDeps } from "./intel.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const PROPOSE = ["owner", "admin", "analyst"] as const;
const APPROVE = ["owner", "admin"] as const;
const CHANNELS: ChangeChannel[] = ["wordpress_plugin", "cloudflare_worker", "api"];
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** Change requests: prepare with a diff, approve (owner/admin only), schedule/pause, verify by re-fetch, roll back. DDSEO writes nothing to a customer site; agents pull approved changes (see delivery.controller.ts). */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class ChangesController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(PROFILE_GUARD) private readonly deps: ProfileDeps) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  private async liveHtml(url: string): Promise<string | null> {
    if (this.deps.fetchHtml) return this.deps.fetchHtml(url);
    const r = await guardedFetch(url, { guard: this.deps.guard, maxBytes: 2_000_000, timeoutMs: 10_000 });
    return r.ok ? r.body : null;
  }
  private async audit(db: Db, t: TenantCtx, action: string, id: string, detail: object) {
    await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,$3,$4,$5)", [t.orgId, t.userId, action, id, JSON.stringify(detail)]);
  }
  private async get(db: Db, id: string) {
    const c = (await db.query("SELECT * FROM change_requests WHERE id = $1", [id])).rows[0];
    if (!c) throw new NotFoundException("change not found");
    return c;
  }
  private async move(db: Db, t: TenantCtx, c: { id: string; status: ChangeStatus }, to: ChangeStatus, set: Record<string, unknown> = {}, action = `change.${to}`) {
    if (!canTransition(c.status, to)) throw new ConflictException(`This change is ${c.status.replace(/_/g, " ")}, so it cannot become ${to.replace(/_/g, " ")}.`);
    const cols = Object.keys(set);
    await db.query(`UPDATE change_requests SET status = $2, version = version + 1${cols.map((k, i) => `, ${k} = $${i + 3}`).join("")} WHERE id = $1`, [c.id, to, ...cols.map((k) => set[k])]);
    await this.audit(db, t, action, c.id, { from: c.status, to });
  }

  /** Prepare a change. Reads the value your last crawl saw, stores it as the base, and returns the diff for the approver. */
  @Post("projects/:projectId/changes")
  @Roles(...PROPOSE)
  propose(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { kind?: ChangeKind; field?: ChangeField; targetUrl?: string; value?: unknown; channel?: ChangeChannel }) {
    const kind = body?.kind, channel = body?.channel;
    if (!kind || !(kind in FIELD_FOR_KIND)) throw new BadRequestException("Choose what to change: title/meta, brand facts, schema or an internal link.");
    if (!channel || !CHANNELS.includes(channel)) throw new BadRequestException("Choose how it will be delivered: WordPress plugin, Cloudflare Worker or API.");
    const field = (body.field ?? FIELD_FOR_KIND[kind][0]) as ChangeField;
    if (!FIELD_FOR_KIND[kind].includes(field)) throw new BadRequestException("That field does not belong to this kind of change.");
    let u: URL;
    try { u = new URL(String(body?.targetUrl ?? "")); } catch { throw new BadRequestException("Enter the full page address, for example https://example.com/page"); }
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(new URL(p.root_url).hostname), h = bare(u.hostname);
      if (h !== own && !h.endsWith(`.${own}`)) throw new BadRequestException("You can only change pages on your own site.");
      let value: string;
      if (kind === "brand_facts") {
        const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as BrandFacts | undefined;
        if (!facts) throw new BadRequestException("Save your brand facts first.");
        value = JSON.stringify(buildOrganizationJsonLd(facts));
      } else if (field === "jsonld") {
        value = typeof body.value === "string" ? body.value : JSON.stringify(body.value ?? null);
        try { const j = JSON.parse(value); if (!j || typeof j !== "object" || !String(j["@context"] ?? "").includes("schema.org")) throw new Error(); } catch { throw new BadRequestException("The structured data must be valid JSON-LD with a schema.org @context."); }
      } else if (field === "internal_link") {
        const v = body.value as { href?: string; anchor?: string } | undefined;
        if (!v?.href || !v.anchor || v.anchor.length > 120) throw new BadRequestException("An internal link needs an address and anchor text (max 120 characters).");
        let lh: URL; try { lh = new URL(v.href, u); } catch { throw new BadRequestException("The link address is not valid."); }
        if (bare(lh.hostname) !== h) throw new BadRequestException("Internal links must point to the same site.");
        value = JSON.stringify({ href: lh.pathname + lh.search, anchor: v.anchor.trim() });
      } else {
        value = typeof body.value === "string" ? normaliseValue(body.value) : "";
        if (!value || value.length > (field === "title" ? 70 : 170)) throw new BadRequestException(field === "title" ? "The title must be 1 to 70 characters." : "The description must be 1 to 170 characters.");
      }
      const page = (await db.query<{ title: string | null; meta: string | null; run: string }>("SELECT p.title, p.meta_description AS meta, r.id AS run FROM crawl_pages p JOIN crawl_runs r ON r.id = p.crawl_run_id WHERE r.project_id = $1 AND p.url = $2 ORDER BY r.finished_at DESC NULLS LAST LIMIT 1", [projectId, u.href])).rows[0];
      if ((field === "title" || field === "meta_description") && !page) throw new BadRequestException("That page was not found in your last crawl. Run a crawl first so the change is built on what the site shows now.");
      const base = field === "title" ? page?.title ?? null : field === "meta_description" ? page?.meta ?? null : null;
      const diff = previewDiff(field, base, value);
      const row = (await db.query("INSERT INTO change_requests (org_id, project_id, kind, field, target_url, channel, proposed, base_value, base_hash, base_run_id, diff, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, status, version",
        [t.orgId, projectId, kind, field, u.href, channel, JSON.stringify({ value }), base, valueHash(base), page?.run ?? null, diff.text, t.userId])).rows[0];
      await this.audit(db, t, "change.proposed", row.id, { kind, field, url: u.href });
      return { ...row, preview: diff, note: "Nothing is applied until it is approved and your delivery agent fetches it." };
    });
  }

  @Get("projects/:projectId/changes")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("status") status?: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return { version: CHANGES_VERSION, changes: (await db.query("SELECT id, kind, field, target_url, channel, status, version, diff, scheduled_for, created_at, approved_at, applied_at, verified_at, evidence FROM change_requests WHERE project_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY created_at DESC LIMIT 100", [projectId, status ?? null])).rows };
    });
  }

  /** Approve: records who and when. Re-reads the live page first; if the value changed since the change was prepared, the change is marked stale and not approved. */
  @Post("changes/:id/approve")
  @Roles(...APPROVE)
  approve(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { expectedVersion?: number }) {
    return this.tx(t, async (db) => {
      const c = await this.get(db, id);
      if (body?.expectedVersion !== undefined && body.expectedVersion !== c.version) throw new ConflictException("This change was edited by someone else. Reload it before approving.");
      if (c.field === "title" || c.field === "meta_description") {
        const html = await this.liveHtml(c.target_url).catch(() => null);
        if (html !== null) {
          const live = fieldPresent(html, c.field, c.id, "\u0000").value;
          if (valueHash(live) !== c.base_hash) { await this.move(db, t, c, "conflict", { evidence: JSON.stringify({ reason: "stale_base", liveValue: live, baseValue: c.base_value }) }, "change.rejected_stale"); return { status: "conflict", stale: true, message: "The page changed since this change was prepared. Prepare it again from the current page." }; }
        }
      }
      await this.move(db, t, c, "approved", { approved_by: t.userId, approved_at: new Date() });
      return { status: "approved", approvedBy: t.userId };
    }).then((r) => { if ((r as { stale?: boolean }).stale) throw new ConflictException((r as { message: string }).message); return r; });
  }

  @Post("changes/:id/reject")
  @Roles(...APPROVE)
  reject(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const c = await this.get(db, id); await this.move(db, t, c, "rejected"); return { status: "rejected" }; });
  }

  @Post("changes/:id/schedule")
  @Roles(...APPROVE)
  schedule(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { at?: string }) {
    const at = body?.at ? new Date(body.at) : null;
    if (!at || Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000 || at.getTime() > Date.now() + 90 * 86_400_000) throw new BadRequestException("Choose a time between now and 90 days ahead.");
    return this.tx(t, async (db) => { const c = await this.get(db, id); await this.move(db, t, c, "scheduled", { scheduled_for: at }); return { status: "scheduled", at }; });
  }
  @Post("changes/:id/pause")
  @Roles(...APPROVE)
  pause(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const c = await this.get(db, id); await this.move(db, t, c, "paused"); return { status: "paused" }; });
  }
  @Post("changes/:id/resume")
  @Roles(...APPROVE)
  resume(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const c = await this.get(db, id); await this.move(db, t, c, c.scheduled_for ? "scheduled" : "approved"); return { status: c.scheduled_for ? "scheduled" : "approved" }; });
  }

  /** Re-fetches the live page and compares it with what was approved. */
  @Post("changes/:id/verify")
  @Roles(...PROPOSE)
  verify(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      const c = await this.get(db, id);
      if (!["applied", "failed_verification", "verified"].includes(c.status)) throw new ConflictException("Only a change your agent has applied can be verified.");
      const html = await this.liveHtml(c.target_url).catch(() => null);
      if (html === null) throw new BadRequestException("The page could not be fetched right now. Try again shortly.");
      const r = fieldPresent(html, c.field, c.id, c.proposed.value);
      const to: ChangeStatus = r.present ? "verified" : "failed_verification";
      const evidence = JSON.stringify({ expected: c.proposed.value, found: r.value, checkedAt: new Date().toISOString() });
      if (c.status !== to) await this.move(db, t, c, to, { verified_at: r.present ? new Date() : null, evidence }); else await db.query("UPDATE change_requests SET evidence = $2 WHERE id = $1", [c.id, evidence]);
      return { status: to, found: r.value };
    });
  }

  /** Ask the agent to restore the previous value. The agent restores only if the live value still equals what was applied, so later edits are never overwritten. */
  @Post("changes/:id/rollback")
  @Roles(...APPROVE)
  rollback(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const c = await this.get(db, id); await this.move(db, t, c, "rollback_requested"); return { status: "rollback_requested", note: "Your delivery agent will restore the previous value if nobody has edited it since." }; });
  }

  @Post("projects/:projectId/delivery-tokens")
  @Roles(...APPROVE)
  createToken(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { channel?: ChangeChannel }) {
    if (!body?.channel || !CHANNELS.includes(body.channel)) throw new BadRequestException("Choose a delivery channel.");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const token = `ddl_${t.orgId}_${randomBytes(24).toString("hex")}`;
      await db.query("INSERT INTO delivery_tokens (org_id, project_id, channel, token_hash, hint, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [t.orgId, projectId, body.channel, sha(token), token.slice(-4), t.userId]);
      return { token, channel: body.channel, note: "Shown once. Put it in your plugin or worker settings." };
    });
  }
  @Get("projects/:projectId/delivery-tokens")
  tokens(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT id, channel, hint, created_at, last_used_at, revoked_at FROM delivery_tokens WHERE project_id = $1 ORDER BY created_at DESC", [projectId])).rows;
    });
  }
  @Post("delivery-tokens/:id/revoke")
  @Roles(...APPROVE)
  revokeToken(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => { const r = await db.query("UPDATE delivery_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id", [id]); if (!r.rows[0]) throw new NotFoundException("token not found"); return { status: "revoked" }; });
  }
}
