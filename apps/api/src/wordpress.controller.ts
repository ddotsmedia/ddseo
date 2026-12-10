import { BadRequestException, Body, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { WordPressError, createWordPressDraft, guardedPostFetch, openTokens, sealTokens } from "@ddseo/providers";
import type { GuardOptions } from "@ddseo/crawler";
import type pg from "pg";
import { GOOGLE, type GoogleDeps } from "./connectors.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const WP_DEPS = Symbol("WP_DEPS");
export interface WpDeps { fetchFn?: typeof fetch; guard?: GuardOptions }
const WRITE = ["owner", "admin", "analyst"] as const;
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** WordPress: store an application password (encrypted) and push drafts. Drafts only: the provider function hard-codes status=draft. Nothing is ever published by DDSEO. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class WordPressController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(GOOGLE) private readonly google: GoogleDeps, @Inject(WP_DEPS) private readonly deps: WpDeps) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/connectors/wordpress")
  @Roles(...WRITE)
  connect(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { siteUrl?: string; username?: string; appPassword?: string }) {
    let u: URL;
    try { u = new URL(String(body?.siteUrl ?? "")); } catch { throw new BadRequestException("Enter your WordPress site address, for example https://example.com"); }
    const username = body?.username?.trim(), pw = body?.appPassword?.trim();
    if (u.protocol !== "https:") throw new BadRequestException("WordPress must use https.");
    if (!username || !pw || pw.length < 8) throw new BadRequestException("Enter the WordPress username and an application password.");
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(new URL(p.root_url).hostname), h = bare(u.hostname);
      if (h !== own && !h.endsWith(`.${own}`) && !own.endsWith(`.${h}`)) throw new BadRequestException("The WordPress site must be on your project's domain.");
      await db.query("UPDATE connectors SET token_ciphertext = NULL, status = 'revoked', revoked_at = now() WHERE project_id = $1 AND provider = 'wordpress' AND status <> 'revoked'", [projectId]);
      const id = (await db.query("INSERT INTO connectors (org_id, project_id, provider, scopes, status) VALUES ($1,$2,'wordpress',$3,'connected') RETURNING id", [t.orgId, projectId, [u.origin]])).rows[0].id as string;
      await db.query("UPDATE connectors SET token_ciphertext = $2 WHERE id = $1", [id, sealTokens({ accessToken: JSON.stringify({ username, appPassword: pw }), refreshToken: null, expiresAt: "2999-01-01T00:00:00.000Z", scopes: [u.origin] }, this.google.key(), id)]);
      return { id, siteUrl: u.origin, status: "connected" };
    });
  }

  @Get("projects/:projectId/wordpress")
  status(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const c = (await db.query("SELECT id, scopes[1] AS site, status FROM connectors WHERE project_id = $1 AND provider = 'wordpress' AND status <> 'revoked' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0];
      return { connected: !!c, site: c?.site ?? null };
    });
  }

  @Post("projects/:projectId/wordpress/draft")
  @Roles(...WRITE)
  draft(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { title?: string; html?: string }) {
    const title = body?.title?.trim(), html = body?.html;
    if (!title || title.length > 200 || typeof html !== "string" || !html.trim() || html.length > 200_000) throw new BadRequestException("A title and the post text are required.");
    return this.tx(t, async (db) => {
      const c = (await db.query<{ id: string; token_ciphertext: Buffer | null; site: string }>("SELECT id, token_ciphertext, scopes[1] AS site FROM connectors WHERE project_id = $1 AND provider = 'wordpress' AND status = 'connected' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0];
      if (!c?.token_ciphertext) throw new BadRequestException("Connect your WordPress site first.");
      const cred = JSON.parse(openTokens(c.token_ciphertext, this.google.key(), c.id).accessToken) as { username: string; appPassword: string };
      try {
        const r = await createWordPressDraft({ siteUrl: c.site, username: cred.username, appPassword: cred.appPassword }, { title, html: html.replace(/<script[\s\S]*?<\/script>/gi, "") }, this.deps.fetchFn ?? guardedPostFetch(this.deps.guard));
        await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'wordpress.draft_created',$3,$4)", [t.orgId, t.userId, projectId, JSON.stringify({ postId: r.id })]);
        return { status: "draft_created", postId: r.id, editUrl: r.editUrl, published: false };
      } catch (e) {
        if (!(e instanceof WordPressError)) throw e;
        const msg = e.reason === "unauthorized" ? "WordPress rejected the username or application password." : e.reason === "forbidden" ? "That WordPress user cannot create posts." : "WordPress could not be reached or did not accept the draft.";
        throw new HttpException({ code: "wordpress_" + e.reason, message: msg }, e.reason === "unavailable" ? 502 : 400);
      }
    });
  }
}
