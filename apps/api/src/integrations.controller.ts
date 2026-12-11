import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Patch, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { checkUrl } from "@ddseo/crawler";
import { ENDPOINT_KINDS, LOOKER_DATASETS, MAX_ACTIVE_API_KEYS, WEBHOOK_EVENTS, endpointUrlProblem, newApiKey, newWebhookSecret, type EndpointKind, type LookerDataset, type WebhookEvent } from "@ddseo/shared";
import type pg from "pg";
import { loadDataset } from "./datasets.js";
import { encryptUrl, pushConfigured, pushEndpointOk, sendTest } from "./events.js";
import { P2_DEPS, type P2Deps } from "./p2deps.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const MANAGE = ["owner", "admin"] as const;
const MAX_ENDPOINTS = 10;

/** Outgoing webhooks, Slack / Teams / Google Chat hooks, API keys and scheduled Google Sheets exports for one workspace. */
@Controller("api/integrations")
@UseGuards(AuthGuard, TenantGuard)
export class IntegrationsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(P2_DEPS) private readonly deps: P2Deps = {}) {}
  private tx<T>(t: TenantCtx, fn: (db: import("@ddseo/db").Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private audit(db: import("@ddseo/db").Db, t: TenantCtx, action: string, target: string, detail: unknown = {}) { return db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,$3,$4,$5)", [t.orgId, t.userId, action, target, JSON.stringify(detail)]); }

  // ---------------------------------------------------------------- hooks
  @Get("endpoints")
  async endpoints(@Tenant() t: TenantCtx) {
    return this.tx(t, async (db) => (await db.query("SELECT id, kind, name, url_host, events, active, last_status, last_at, failures, created_at FROM integration_endpoints ORDER BY created_at")).rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, host: r.url_host, events: r.events, active: r.active, lastStatus: r.last_status, lastAt: r.last_at, failures: r.failures, createdAt: r.created_at })));
  }

  @Post("endpoints")
  @Roles(...MANAGE)
  @HttpCode(201)
  async createEndpoint(@Tenant() t: TenantCtx, @Body() body: { kind?: string; name?: string; url?: string; events?: string[] }) {
    const kind = body?.kind as EndpointKind;
    if (!ENDPOINT_KINDS.includes(kind)) throw new BadRequestException("kind must be webhook, slack, teams or gchat");
    const name = String(body?.name ?? "").trim() || { webhook: "Webhook", slack: "Slack", teams: "Microsoft Teams", gchat: "Google Chat" }[kind];
    if (name.length > 80) throw new BadRequestException("name is too long (max 80)");
    const url = String(body?.url ?? "").trim();
    const problem = endpointUrlProblem(kind, url);
    if (problem) throw new BadRequestException(problem);
    try { checkUrl(url, this.deps.guard ?? {}); } catch { throw new BadRequestException("This address is not allowed: private, local and non-standard-port addresses are blocked."); }
    const events = Array.isArray(body?.events) && body.events.length ? body.events : [...WEBHOOK_EVENTS];
    if (!events.every((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e))) throw new BadRequestException(`events must be among ${WEBHOOK_EVENTS.join(", ")}`);
    let blob: Buffer, secretBlob: Buffer | null = null, secret: string | null = null;
    try { blob = encryptUrl(url); if (kind === "webhook") { secret = newWebhookSecret(); secretBlob = encryptUrl(secret); } } catch { throw new ServiceUnavailableException("Encryption is not configured on this server (TOKEN_ENC_KEY)."); }
    const host = new URL(url).hostname;
    const row = await this.tx(t, async (db) => {
      if ((await db.query<{ n: number }>("SELECT count(*)::int n FROM integration_endpoints")).rows[0]!.n >= MAX_ENDPOINTS) throw new ConflictException(`Up to ${MAX_ENDPOINTS} hooks per workspace.`);
      const r = (await db.query<{ id: string }>("INSERT INTO integration_endpoints (org_id, kind, name, url_enc, url_host, secret_enc, events, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [t.orgId, kind, name, blob, host, secretBlob, events, t.userId])).rows[0]!;
      await this.audit(db, t, "integration.created", r.id, { kind, host });
      return r;
    });
    await this.pool.query("INSERT INTO sweep_index (kind, ref_id, org_id) VALUES ('integration',$1,$2) ON CONFLICT DO NOTHING", [row.id, t.orgId]);
    return { id: row.id, kind, name, host, events, ...(secret ? { secret, secretNote: "Shown once. Use it to verify the X-DDSEO-Signature header." } : {}) };
  }

  @Patch("endpoints/:id")
  @Roles(...MANAGE)
  async patchEndpoint(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { active?: boolean; events?: string[]; name?: string }) {
    if (body?.active !== undefined && typeof body.active !== "boolean") throw new BadRequestException("active must be true or false");
    if (body?.events !== undefined && (!Array.isArray(body.events) || !body.events.length || !body.events.every((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e)))) throw new BadRequestException(`events must be among ${WEBHOOK_EVENTS.join(", ")}`);
    const r = await this.tx(t, async (db) => {
      const x = (await db.query("UPDATE integration_endpoints SET active = coalesce($2, active), events = coalesce($3, events), name = coalesce($4, name), failures = CASE WHEN $2 THEN 0 ELSE failures END, cursor_at = CASE WHEN $2 AND NOT active THEN now() ELSE cursor_at END WHERE id = $1 RETURNING id, active, events, name", [id, body?.active ?? null, body?.events ?? null, body?.name?.trim().slice(0, 80) || null])).rows[0];
      if (x) await this.audit(db, t, "integration.updated", id, { active: body?.active });
      return x;
    });
    if (!r) throw new NotFoundException("hook not found");
    return r;
  }

  @Delete("endpoints/:id")
  @Roles(...MANAGE)
  @HttpCode(200)
  async deleteEndpoint(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await this.tx(t, async (db) => { const x = (await db.query("DELETE FROM integration_endpoints WHERE id = $1 RETURNING id", [id])).rows[0]; if (x) await this.audit(db, t, "integration.deleted", id); return x; });
    if (!r) throw new NotFoundException("hook not found");
    await this.pool.query("DELETE FROM sweep_index WHERE kind = 'integration' AND ref_id = $1 AND org_id = $2", [id, t.orgId]);
    return { deleted: true };
  }

  @Post("endpoints/:id/test")
  @Roles(...MANAGE)
  @HttpCode(200)
  async test(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await sendTest(this.pool, t.orgId, id, this.deps);
    if (!r) throw new NotFoundException("hook not found");
    return { ok: r.ok, status: r.status, error: r.error ?? null };
  }

  @Get("endpoints/:id/deliveries")
  async deliveries(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM integration_endpoints WHERE id = $1", [id])).rows[0]) throw new NotFoundException("hook not found");
      return (await db.query("SELECT id, event, status, attempts, http_status, error, created_at, sent_at FROM integration_deliveries WHERE endpoint_id = $1 ORDER BY created_at DESC LIMIT 30", [id])).rows;
    });
  }

  // ---------------------------------------------------------------- API keys
  @Get("keys")
  async keys(@Tenant() t: TenantCtx) {
    return this.tx(t, async (db) => (await db.query("SELECT id, name, prefix, last_used_at, revoked_at, created_at FROM api_keys ORDER BY created_at DESC")).rows);
  }

  @Post("keys")
  @Roles(...MANAGE)
  @HttpCode(201)
  async createKey(@Tenant() t: TenantCtx, @Body() body: { name?: string }) {
    const name = String(body?.name ?? "").trim() || "API key";
    if (name.length > 80) throw new BadRequestException("name is too long (max 80)");
    const k = newApiKey();
    const id = await this.tx(t, async (db) => {
      if ((await db.query<{ n: number }>("SELECT count(*)::int n FROM api_keys WHERE revoked_at IS NULL")).rows[0]!.n >= MAX_ACTIVE_API_KEYS) throw new ConflictException(`Up to ${MAX_ACTIVE_API_KEYS} active keys. Revoke one first.`);
      const r = (await db.query<{ id: string }>("INSERT INTO api_keys (org_id, name, prefix, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [t.orgId, name, k.prefix, t.userId])).rows[0]!;
      await this.audit(db, t, "api_key.created", r.id, { prefix: k.prefix });
      return r.id;
    });
    await this.pool.query("INSERT INTO api_key_index (key_hash, org_id, key_id) VALUES ($1,$2,$3)", [k.hash, t.orgId, id]);
    return { id, name, prefix: k.prefix, key: k.key, note: "Copy the key now: it is shown once and only a hash is stored." };
  }

  @Delete("keys/:id")
  @Roles(...MANAGE)
  @HttpCode(200)
  async revokeKey(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await this.tx(t, async (db) => { const x = (await db.query("UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id", [id])).rows[0]; if (x) await this.audit(db, t, "api_key.revoked", id); return x; });
    if (!r) throw new NotFoundException("key not found or already revoked");
    await this.pool.query("DELETE FROM api_key_index WHERE key_id = $1 AND org_id = $2", [id, t.orgId]);
    return { revoked: true };
  }

  // ---------------------------------------------------------------- scheduled export to Google Sheets
  @Get("sheets")
  async sheets(@Tenant() t: TenantCtx) {
    return this.tx(t, async (db) => (await db.query("SELECT s.id, s.project_id, p.name AS project, s.dataset, s.spreadsheet_id, s.sheet_name, s.cadence, s.last_run_at, s.last_status, s.last_rows FROM sheet_exports s JOIN projects p ON p.id = s.project_id ORDER BY s.created_at")).rows);
  }

  @Post("sheets")
  @Roles(...MANAGE)
  @HttpCode(201)
  async createSheet(@Tenant() t: TenantCtx, @Body() body: { projectId?: string; dataset?: string; spreadsheet?: string; sheetName?: string; cadence?: string }) {
    const dataset = body?.dataset as LookerDataset;
    if (!LOOKER_DATASETS.includes(dataset)) throw new BadRequestException(`dataset must be one of ${LOOKER_DATASETS.join(", ")}`);
    const cadence = body?.cadence === "daily" ? "daily" : "weekly";
    const sid = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/.exec(String(body?.spreadsheet ?? ""))?.[1] ?? (/^[A-Za-z0-9_-]{20,100}$/.test(String(body?.spreadsheet ?? "")) ? String(body?.spreadsheet) : null);
    if (!sid) throw new BadRequestException("Paste the Google Sheets address or its ID.");
    const sheetName = String(body?.sheetName ?? "DDSEO").trim().slice(0, 60) || "DDSEO";
    if (!/^[^\[\]*?:/\\]+$/.test(sheetName)) throw new BadRequestException("The tab name cannot contain [ ] * ? : / \\");
    if (typeof body?.projectId !== "string") throw new BadRequestException("projectId required");
    const id = await this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [body.projectId])).rows[0]) throw new NotFoundException("project not found");
      const r = (await db.query<{ id: string }>("INSERT INTO sheet_exports (org_id, project_id, dataset, spreadsheet_id, sheet_name, cadence, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [t.orgId, body.projectId, dataset, sid, sheetName, cadence, t.userId])).rows[0]!;
      await this.audit(db, t, "sheet_export.created", r.id, { dataset, cadence });
      return r.id;
    });
    await this.pool.query("INSERT INTO sweep_index (kind, ref_id, org_id, project_id) VALUES ('sheet',$1,$2,$3) ON CONFLICT DO NOTHING", [id, t.orgId, body.projectId]);
    return { id, dataset, spreadsheetId: sid, sheetName, cadence };
  }

  @Delete("sheets/:id")
  @Roles(...MANAGE)
  @HttpCode(200)
  async deleteSheet(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await this.tx(t, async (db) => (await db.query("DELETE FROM sheet_exports WHERE id = $1 RETURNING id", [id])).rows[0]);
    if (!r) throw new NotFoundException("export not found");
    await this.pool.query("DELETE FROM sweep_index WHERE kind = 'sheet' AND ref_id = $1 AND org_id = $2", [id, t.orgId]);
    return { deleted: true };
  }

  @Post("sheets/:id/run")
  @Roles(...MANAGE)
  @HttpCode(200)
  async runSheet(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await runSheetExport(this.pool, t.orgId, id, this.deps);
    if (!r) throw new NotFoundException("export not found");
    return r;
  }
}

/** Builds the dataset and hands it to the Sheets writer. Without the Google OAuth app + Sheets scope the writer is absent: the run is recorded as no_provider (nothing is lost, the same data is downloadable as CSV). */
export async function runSheetExport(pool: pg.Pool, orgId: string, id: string, deps: P2Deps = {}, now = new Date()): Promise<{ status: string; rows: number } | null> {
  const s = await withTenant(orgId, async (db) => (await db.query<{ project_id: string; dataset: LookerDataset; spreadsheet_id: string; sheet_name: string }>("SELECT project_id, dataset, spreadsheet_id, sheet_name FROM sheet_exports WHERE id = $1", [id])).rows[0], pool);
  if (!s) return null;
  const ds = await withTenant(orgId, (db) => loadDataset(db, s.project_id, s.dataset, now), pool);
  const values = [ds.headers, ...ds.rows.map((r) => ds.headers.map((h) => r[h] ?? ""))];
  const status = deps.sheets ? await deps.sheets({ spreadsheetId: s.spreadsheet_id, sheetName: s.sheet_name, rows: values }).catch(() => "failed" as const) : "no_provider";
  await withTenant(orgId, (db) => db.query("UPDATE sheet_exports SET last_run_at = $2, last_status = $3, last_rows = $4 WHERE id = $1", [id, now, status, ds.rows.length]), pool);
  return { status, rows: ds.rows.length };
}

/** Sweep: runs the exports that are due (daily or weekly). Light mode: at most 10 per tick. */
export async function sweepSheetExports(pool: pg.Pool, deps: P2Deps = {}, now = new Date()): Promise<number> {
  const idx = (await pool.query<{ org_id: string; ref_id: string }>("SELECT org_id, ref_id FROM sweep_index WHERE kind = 'sheet'")).rows;
  let n = 0;
  for (const i of idx) {
    if (n >= 10) break;
    const due = await withTenant(i.org_id, async (db) => (await db.query("SELECT 1 FROM sheet_exports WHERE id = $1 AND (last_run_at IS NULL OR last_run_at < $2::timestamptz - CASE cadence WHEN 'daily' THEN interval '23 hours' ELSE interval '6 days 23 hours' END)", [i.ref_id, now])).rows[0], pool);
    if (due) { await runSheetExport(pool, i.org_id, i.ref_id, deps, now).catch(() => null); n++; }
  }
  return n;
}

/** Web push: subscription storage (per user). Push services only; the sender never contacts any other host. */
@Controller("api/push")
@UseGuards(AuthGuard)
export class PushController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  @Get("config")
  async config(@UserId() userId: string) {
    const n = (await this.pool.query<{ n: number }>("SELECT count(*)::int n FROM push_subscriptions WHERE user_id = $1", [userId])).rows[0]!.n;
    const on = (await this.pool.query<{ push_on: boolean }>("SELECT push_on FROM alert_prefs WHERE user_id = $1", [userId])).rows[0]?.push_on ?? true;
    return { configured: pushConfigured(), publicKey: process.env.VAPID_PUBLIC_KEY ?? null, devices: n, enabled: on };
  }
  @Post("subscribe")
  @HttpCode(201)
  async subscribe(@UserId() userId: string, @Body() body: { endpoint?: string; keys?: { p256dh?: string; auth?: string }; locale?: string }) {
    const { endpoint, keys } = body ?? {};
    if (typeof endpoint !== "string" || !pushEndpointOk(endpoint)) throw new BadRequestException("This browser's push service is not supported.");
    if (typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string" || keys.p256dh.length > 200 || keys.auth.length > 100 || !/^[A-Za-z0-9_-]+=*$/.test(keys.p256dh) || !/^[A-Za-z0-9_-]+=*$/.test(keys.auth)) throw new BadRequestException("invalid subscription keys");
    const n = (await this.pool.query<{ n: number }>("SELECT count(*)::int n FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2", [userId, endpoint])).rows[0]!.n;
    if (n >= 10) throw new ForbiddenException("Up to 10 devices per account.");
    await this.pool.query("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, locale) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4, locale = $5", [userId, endpoint, keys.p256dh, keys.auth, body?.locale === "ar" ? "ar" : "en"]);
    return { subscribed: true };
  }
  @Post("unsubscribe")
  @HttpCode(200)
  async unsubscribe(@UserId() userId: string, @Body() body: { endpoint?: string }) {
    await this.pool.query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2", [userId, String(body?.endpoint ?? "")]);
    return { subscribed: false };
  }
}
