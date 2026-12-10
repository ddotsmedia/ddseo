import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { withTenant, type Db } from "@ddseo/db";
import { signState, verifyState } from "@ddseo/shared";
import {
  GOOGLE_SCOPES, GoogleApiError, GoogleAuthError, buildAuthUrl, exchangeCode, googleConfigFromEnv, openTokens, revokeToken, sealTokens,
  type FetchFn, type GoogleConfig, type GoogleService,
} from "@ddseo/providers";
import { encKeyFromEnv } from "@ddseo/shared";
import type pg from "pg";
import { COLLECT_QUEUE, type CollectQueue } from "./queue.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type Role, type TenantCtx } from "./tenant.js";

export const GOOGLE = Symbol("GOOGLE");
/** Injected so tests never reach Google and so a missing GOOGLE_* config degrades to a clear 503, not a crash. */
export interface GoogleDeps { cfg: GoogleConfig | null; fetchFn: FetchFn; key: () => Buffer }
export const defaultGoogleDeps = (): GoogleDeps => ({ cfg: googleConfigFromEnv(), fetchFn: fetch, key: () => encKeyFromEnv() });

const WRITE: Role[] = ["owner", "admin", "analyst"];
const SERVICES = Object.keys(GOOGLE_SCOPES) as GoogleService[];
const DEFAULT_SERVICES: GoogleService[] = ["gsc", "ga4"];     // Merchant and Business Profile are opt-in: they ask for more access
const GSC_SITE = /^(sc-domain:[a-z0-9.-]+|https?:\/\/[^\s]+)$/i;
const GA4_PROPERTY = /^\d{1,20}$/;

interface StatePayload { orgId: string; projectId: string; userId: string; services: GoogleService[]; [k: string]: unknown }

@Controller("api")
export class ConnectorsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(GOOGLE) private readonly google: GoogleDeps, @Inject(COLLECT_QUEUE) private readonly collectQueue: CollectQueue) {}

  private tx<T>(orgId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(orgId, fn, this.pool);
  }
  private cfg(): GoogleConfig {
    if (!this.google.cfg) throw new ServiceUnavailableException("google_not_configured");
    return this.google.cfg;
  }

  /** Never returns token material: explicit column list, no ciphertext. */
  @Get("projects/:projectId/connectors")
  @UseGuards(AuthGuard, TenantGuard)
  async list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t.orgId, async (db) => {
      const { rows } = await db.query(
        `SELECT c.id, c.provider, c.scopes, c.status, c.last_ok_at, c.last_error, c.token_expires_at, c.revoked_at, c.created_at,
                coalesce(json_agg(json_build_object('id', p.id, 'kind', p.kind, 'external_id', p.external_id)) FILTER (WHERE p.id IS NOT NULL), '[]') AS properties
           FROM connectors c LEFT JOIN properties p ON p.connector_id = c.id
          WHERE c.project_id = $1 GROUP BY c.id ORDER BY c.created_at DESC`, [projectId]);
      return rows;
    });
  }

  @Post("projects/:projectId/connectors/google/start")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async start(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { services?: string[] }) {
    const cfg = this.cfg();
    const services = (body?.services?.length ? body.services : DEFAULT_SERVICES) as GoogleService[];
    if (!services.every((s) => SERVICES.includes(s))) throw new BadRequestException("unknown service");
    await this.tx(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
    });
    const state = signState({ orgId: t.orgId, projectId, userId: t.userId, services }, this.google.key());
    return { authUrl: buildAuthUrl(cfg, { state, services }) };
  }

  /** Browser redirect target. The signed state names the org/project; the session user must match and still be a writer there. */
  @Get("connectors/google/callback")
  @UseGuards(AuthGuard)
  async callback(@UserId() userId: string, @Query("code") code?: string, @Query("state") state?: string, @Query("error") error?: string) {
    const cfg = this.cfg();
    if (error) throw new BadRequestException(`google_denied:${error}`);
    if (!code || !state) throw new BadRequestException("missing code or state");
    const s = verifyState<StatePayload>(state, this.google.key());
    if (!s) throw new BadRequestException("invalid or expired state");
    if (s.userId !== userId) throw new ForbiddenException();

    const role = (await this.tx(s.orgId, async (db) => (await db.query<{ role: Role }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [s.orgId, userId])).rows[0]?.role));
    if (!role || !WRITE.includes(role)) throw new ForbiddenException();

    let tokens;
    try {
      tokens = await exchangeCode(cfg, code, this.google.fetchFn);
    } catch (e) {
      if (e instanceof GoogleAuthError) throw new BadRequestException("google_code_rejected");
      if (e instanceof GoogleApiError) throw new ServiceUnavailableException("google_unavailable");
      throw e;
    }
    const wanted = s.services.map((x) => GOOGLE_SCOPES[x]);
    const complete = wanted.every((sc) => tokens.scopes.includes(sc));
    const id = randomUUID();
    const status = tokens.refreshToken ? (complete ? "connected" : "partial") : "needs_reauth";
    await this.tx(s.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [s.projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query(
        `INSERT INTO connectors (id, org_id, project_id, provider, scopes, token_ciphertext, status, token_expires_at, last_ok_at)
         VALUES ($1,$2,$3,'google',$4,$5,$6,$7, now())`,
        [id, s.orgId, s.projectId, tokens.scopes, sealTokens(tokens, this.google.key(), id), status, tokens.expiresAt]);
    });
    return { id, status, scopes: tokens.scopes };
  }

  /** Microsoft Clarity: the customer pastes a project API token (Clarity > Settings > Data export). Stored encrypted, never returned. */
  @Post("projects/:projectId/connectors/clarity")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async connectClarity(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { token?: string }) {
    const token = body?.token?.trim();
    if (!token || token.length < 16 || token.length > 4000 || /s/.test(token)) throw new BadRequestException("Paste the Clarity API token (no spaces).");
    return this.tx(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query("UPDATE connectors SET token_ciphertext = NULL, status = 'revoked', revoked_at = now() WHERE project_id = $1 AND provider = 'clarity' AND status <> 'revoked'", [projectId]);
      const id = (await db.query("INSERT INTO connectors (org_id, project_id, provider, status) VALUES ($1,$2,'clarity','connected') RETURNING id", [t.orgId, projectId])).rows[0].id as string;
      const sealed = sealTokens({ accessToken: token, refreshToken: null, expiresAt: "2999-01-01T00:00:00.000Z", scopes: [] }, this.google.key(), id);
      await db.query("UPDATE connectors SET token_ciphertext = $2 WHERE id = $1", [id, sealed]);
      return { id, provider: "clarity", status: "connected" };
    });
  }

  /** Latest Clarity behaviour per page. null when nothing was collected (missing is not zero); never exposes raw provider rows beyond the allowed display fields. */
  @Get("projects/:projectId/behaviour")
  @UseGuards(AuthGuard, TenantGuard)
  async behaviour(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const c = (await db.query("SELECT id, status, last_ok_at, last_error FROM connectors WHERE project_id = $1 AND provider = 'clarity' AND status <> 'revoked' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0] ?? null;
      const rows = (await db.query<{ value: Record<string, unknown>; observed_at: Date }>(
        "SELECT DISTINCT ON (subject_id) value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'clarity_page' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const pages = rows.map((r) => ({ ...r.value, observedAt: r.observed_at })) as unknown as { url: string; rageClickPct: number | null; deadClickPct: number | null; sessions: number | null }[];
      pages.sort((a, b) => (b.rageClickPct ?? -1) - (a.rageClickPct ?? -1) || (b.deadClickPct ?? -1) - (a.deadClickPct ?? -1));
      return { info_class: "connected", connector: c && { id: c.id, status: c.status, lastOkAt: c.last_ok_at, lastError: c.last_error }, pages: pages.length ? pages.slice(0, 50) : null };
    });
  }

  /** Choose which GSC site / GA4 property this connector reads. */
  @Post("connectors/:id/properties")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async selectProperty(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { kind?: string; externalId?: string }) {
    const kind = body?.kind, externalId = body?.externalId?.trim();
    if (kind !== "gsc" && kind !== "ga4") throw new BadRequestException("kind must be gsc or ga4");
    if (!externalId || !(kind === "gsc" ? GSC_SITE : GA4_PROPERTY).test(externalId)) throw new BadRequestException("invalid property id");
    return this.tx(t.orgId, async (db) => {
      const c = (await db.query("SELECT project_id, scopes, status FROM connectors WHERE id = $1", [id])).rows[0];
      if (!c) throw new NotFoundException("connector not found");
      if (c.status === "revoked") throw new BadRequestException("connector revoked");
      if (!c.scopes.includes(GOOGLE_SCOPES[kind])) throw new BadRequestException("connector was not granted this scope");
      const { rows } = await db.query(
        `INSERT INTO properties (org_id, project_id, kind, external_id, connector_id) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (project_id, kind, external_id) DO UPDATE SET connector_id = EXCLUDED.connector_id RETURNING id`,
        [t.orgId, c.project_id, kind, externalId, id]);
      return { id: rows[0].id, kind, externalId };
    });
  }

  /** Queue a GSC/GA4 collection for this connector. Needs at least one selected property and a usable grant. */
  @Post("connectors/:id/collect")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  @HttpCode(202)
  async collect(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const c = await this.tx(t.orgId, async (db) => (await db.query<{ status: string; props: number; provider: string; last_ok_at: Date | null }>(
      "SELECT c.status, c.provider, c.last_ok_at, (SELECT count(*)::int FROM properties p WHERE p.connector_id = c.id) AS props FROM connectors c WHERE c.id = $1", [id])).rows[0]);
    if (!c) throw new NotFoundException("connector not found");
    if (c.status !== "connected" && c.status !== "partial") throw new BadRequestException(`connector is ${c.status}; reconnect it first`);
    if (c.provider === "clarity" && c.last_ok_at && Date.now() - new Date(c.last_ok_at).getTime() < 20 * 3_600_000) throw new BadRequestException("Clarity data was refreshed recently. Clarity allows only a few requests a day, so try again tomorrow.");
    if (c.provider !== "clarity" && c.props === 0) throw new BadRequestException("select a Search Console site or GA4 property first");
    try {
      await this.collectQueue.enqueue({ orgId: t.orgId, connectorId: id });
    } catch {
      throw new ServiceUnavailableException("could not enqueue collection");
    }
    return { status: "queued" };
  }

  /** Revoke at Google (best effort) and wipe the stored tokens regardless; the row stays as an audit trail. */
  @Delete("connectors/:id")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async revoke(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const row = await this.tx(t.orgId, async (db) => (await db.query<{ token_ciphertext: Buffer | null; status: string; provider: string }>("SELECT token_ciphertext, status, provider FROM connectors WHERE id = $1", [id])).rows[0]);
    if (!row) throw new NotFoundException("connector not found");
    if (row.status === "revoked") return { status: "revoked", remoteRevoked: true };
    let remoteRevoked = false;
    if (row.provider === "clarity") remoteRevoked = true;       // Clarity has no revoke API and its token must never be sent to Google; the customer rotates it in Clarity
    else if (row.token_ciphertext) {
      try {
        const tokens = openTokens(row.token_ciphertext, this.google.key(), id);
        remoteRevoked = await revokeToken(tokens.refreshToken ?? tokens.accessToken, this.google.fetchFn);
      } catch { remoteRevoked = false; }
    }
    await this.tx(t.orgId, (db) => db.query(
      "UPDATE connectors SET token_ciphertext = NULL, token_expires_at = NULL, status = 'revoked', revoked_at = now(), last_error = $2 WHERE id = $1",
      [id, remoteRevoked ? null : "remote revoke not confirmed; local tokens deleted"]));
    return { status: "revoked", remoteRevoked };
  }
}
