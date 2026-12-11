import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Patch, Post, UseGuards } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { withTenant, type Db } from "@ddseo/db";
import { INVITE_DAYS, INVITE_ROLES, inviteEmailText, normEmail, type InviteRole } from "@ddseo/shared";
import type pg from "pg";
import { sendMail } from "./mail.js";
import { PUBLIC_DEPS, type PublicDeps } from "./public.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type Role, type TenantCtx } from "./tenant.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const web = () => (process.env.WEB_URL ?? "http://localhost:3010").replace(/\/$/, "");
const MANAGE = ["owner", "admin"] as const;

/** Team: members and roles, invitations by email (pending list, revoke), remove member. Owner is never invited and never removed here. */
@Controller("api/team")
@UseGuards(AuthGuard)
export class TeamController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(PUBLIC_DEPS) private readonly deps: PublicDeps = {}) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private audit(db: Db, t: TenantCtx, action: string, target: string, detail: unknown) { return db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,$3,$4,$5)", [t.orgId, t.userId, action, target, JSON.stringify(detail)]); }

  @Get()
  @UseGuards(TenantGuard)
  async overview(@Tenant() t: TenantCtx) {
    return this.tx(t, async (db) => {
      const members = (await db.query<{ user_id: string; email: string; name: string | null; role: Role; created_at: Date }>(
        "SELECT m.user_id, u.email, u.name, m.role, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 ORDER BY array_position(ARRAY['owner','admin','analyst','client_viewer']::text[], m.role::text), u.email", [t.orgId])).rows;
      const invites = (await db.query("SELECT id, email, role, expires_at, created_at FROM team_invites WHERE accepted_at IS NULL ORDER BY created_at DESC")).rows;
      return { you: { userId: t.userId, role: t.role }, canManage: (MANAGE as readonly string[]).includes(t.role), members: members.map((m) => ({ userId: m.user_id, email: m.email, name: m.name, role: m.role, isYou: m.user_id === t.userId, since: m.created_at })), invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expires_at, expired: new Date(i.expires_at) < new Date(), createdAt: i.created_at })) };
    });
  }

  @Post("invites")
  @UseGuards(TenantGuard) @Roles(...MANAGE)
  @HttpCode(201)
  async invite(@Tenant() t: TenantCtx, @Body() body: { email?: string; role?: string; locale?: string }) {
    const email = normEmail(body?.email ?? "");
    if (!email) throw new BadRequestException("Enter a valid email address.");
    const role = body?.role as InviteRole;
    if (!INVITE_ROLES.includes(role)) throw new BadRequestException("role must be admin, analyst or client_viewer");
    if (role === "admin" && t.role !== "owner") throw new ForbiddenException("Only the owner can invite an admin.");
    const lang = body?.locale === "ar" ? "ar" : "en";
    const token = randomBytes(24).toString("base64url"), expires = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    const { inv, workspace, inviter } = await this.tx(t, async (db) => {
      if ((await db.query("SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND lower(u.email) = $2", [t.orgId, email])).rows[0]) throw new ConflictException("This person is already a member of the workspace.");
      await db.query("DELETE FROM team_invites WHERE lower(email) = $1 AND accepted_at IS NULL", [email]);   // a new invite replaces an older pending one
      const inv = (await db.query<{ id: string }>("INSERT INTO team_invites (org_id, email, role, token_hash, invited_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [t.orgId, email, role, sha(token), t.userId, expires])).rows[0]!;
      await this.audit(db, t, "team.invited", inv.id, { role });
      const workspace = (await db.query<{ name: string }>("SELECT name FROM organisations WHERE id = $1", [t.orgId])).rows[0]?.name ?? "DDSEO";
      const inviter = (await db.query<{ email: string; name: string | null }>("SELECT email, name FROM users WHERE id = $1", [t.userId])).rows[0];
      return { inv, workspace, inviter: inviter?.name || inviter?.email || "A teammate" };
    });
    await this.pool.query("DELETE FROM team_invite_index WHERE org_id = $1 AND lower(email) = $2", [t.orgId, email]);
    await this.pool.query("INSERT INTO team_invite_index (token_hash, org_id, invite_id, email, role, expires_at) VALUES ($1,$2,$3,$4,$5,$6)", [sha(token), t.orgId, inv.id, email, role, expires]);
    const link = `${web()}${lang === "ar" ? "/ar" : ""}/accept-invite?token=${token}`;
    const mail = inviteEmailText({ workspace, inviter, role, link, days: INVITE_DAYS, lang });
    const delivered = await sendMail(this.pool, { to: email, kind: "team_invite", subject: mail.subject, body: mail.body, dedupeKey: `invite:${inv.id}` }, this.deps.send);
    // The inviter always gets the link back so it can be shared by hand when email is not configured.
    return { id: inv.id, email, role, expiresAt: expires.toISOString(), acceptPath: `${lang === "ar" ? "/ar" : ""}/accept-invite?token=${token}`, emailStatus: delivered };
  }

  @Delete("invites/:id")
  @UseGuards(TenantGuard) @Roles(...MANAGE)
  @HttpCode(200)
  async revoke(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await this.tx(t, async (db) => { const x = (await db.query("DELETE FROM team_invites WHERE id = $1 AND accepted_at IS NULL RETURNING id", [id])).rows[0]; if (x) await this.audit(db, t, "team.invite_revoked", id, {}); return x; });
    if (!r) throw new NotFoundException("invitation not found");
    await this.pool.query("DELETE FROM team_invite_index WHERE invite_id = $1 AND org_id = $2", [id, t.orgId]);
    return { revoked: true };
  }

  @Patch("members/:userId")
  @UseGuards(TenantGuard) @Roles(...MANAGE)
  async setRole(@Tenant() t: TenantCtx, @Param("userId", ParseUUIDPipe) userId: string, @Body() body: { role?: string }) {
    const role = body?.role as InviteRole;
    if (!INVITE_ROLES.includes(role)) throw new BadRequestException("role must be admin, analyst or client_viewer");
    if (role === "admin" && t.role !== "owner") throw new ForbiddenException("Only the owner can make someone an admin.");
    return this.tx(t, async (db) => {
      const cur = (await db.query<{ role: Role }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [t.orgId, userId])).rows[0];
      if (!cur) throw new NotFoundException("member not found");
      if (cur.role === "owner") throw new ForbiddenException("The owner's role cannot be changed.");
      if (cur.role === "admin" && t.role !== "owner") throw new ForbiddenException("Only the owner can change an admin.");
      await db.query("UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2", [t.orgId, userId, role]);
      await this.audit(db, t, "team.role_changed", userId, { from: cur.role, to: role });
      return { userId, role };
    });
  }

  /** Remove a member (owner/admin) or leave the workspace yourself (anyone but the owner). */
  @Delete("members/:userId")
  @UseGuards(TenantGuard)
  @HttpCode(200)
  async remove(@Tenant() t: TenantCtx, @Param("userId", ParseUUIDPipe) userId: string) {
    const self = userId === t.userId;
    if (!self && !(MANAGE as readonly string[]).includes(t.role)) throw new ForbiddenException();
    return this.tx(t, async (db) => {
      const cur = (await db.query<{ role: Role }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [t.orgId, userId])).rows[0];
      if (!cur) throw new NotFoundException("member not found");
      if (cur.role === "owner") throw new ForbiddenException("The owner cannot be removed.");
      if (cur.role === "admin" && !self && t.role !== "owner") throw new ForbiddenException("Only the owner can remove an admin.");
      await db.query("DELETE FROM memberships WHERE org_id = $1 AND user_id = $2", [t.orgId, userId]);
      await this.audit(db, t, self ? "team.left" : "team.removed", userId, { role: cur.role });
      return { removed: true };
    });
  }

  // ---- accept link: signed in, no workspace header (the token names the workspace); the invited email must match the account
  @Get("invite/:token")
  async peek(@UserId() userId: string, @Param("token") token: string) {
    const inv = await this.find(token);
    const me = (await this.pool.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [userId])).rows[0]!;
    const workspace = await withTenant(inv.org_id, async (db) => (await db.query<{ name: string }>("SELECT name FROM organisations WHERE id = $1", [inv.org_id])).rows[0]?.name ?? "", this.pool);
    return { workspace, role: inv.role, email: inv.email, matches: me.email.toLowerCase() === inv.email, expiresAt: inv.expires_at };
  }

  @Post("invite/:token/accept")
  @HttpCode(200)
  async accept(@UserId() userId: string, @Param("token") token: string) {
    const inv = await this.find(token);
    const me = (await this.pool.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [userId])).rows[0]!;
    if (me.email.toLowerCase() !== inv.email) throw new ForbiddenException("This invitation was sent to a different email address. Sign in with that address.");
    await withTenant(inv.org_id, async (db) => {
      const row = (await db.query("SELECT id FROM team_invites WHERE id = $1 AND accepted_at IS NULL AND expires_at > now()", [inv.invite_id])).rows[0];
      if (!row) throw new NotFoundException("This invitation has expired or was withdrawn.");
      await db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT (org_id, user_id) DO NOTHING", [inv.org_id, userId, inv.role]);
      await db.query("UPDATE team_invites SET accepted_at = now() WHERE id = $1", [inv.invite_id]);
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'team.accepted',$3,$4)", [inv.org_id, userId, inv.invite_id, JSON.stringify({ role: inv.role })]);
    }, this.pool);
    await this.pool.query("DELETE FROM team_invite_index WHERE token_hash = $1", [sha(token)]);
    return { orgId: inv.org_id, role: inv.role };
  }

  private async find(token: string) {
    if (!TOKEN_RE.test(token)) throw new NotFoundException("This invitation is not valid.");
    const inv = (await this.pool.query<{ org_id: string; invite_id: string; email: string; role: InviteRole; expires_at: Date }>("SELECT org_id, invite_id, email, role, expires_at FROM team_invite_index WHERE token_hash = $1 AND expires_at > now()", [sha(token)])).rows[0];
    if (!inv) throw new NotFoundException("This invitation has expired or was withdrawn.");
    return inv;
  }
}
