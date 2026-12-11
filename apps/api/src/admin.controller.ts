import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { RULESET_VERSION } from "@ddseo/audit-rules";
import { LICENCE_DAYS, LICENCE_LIMITS, generateLicenceKey, hashLicenceKey, licenceState, trialState } from "@ddseo/shared";
import type pg from "pg";
import { AdminGuard, Adm } from "./admin.guard.js";
import { ADMIN_QUEUE_NAMES, QUEUE_ADMIN, type QueueAdmin } from "./admin-queues.js";
import { PROVIDERS, SETTING_DEFAULTS, addAdmin, audit, cached, clearAdminCache, eachOrg, getSettings, isAdminEmail, listOrgs, NOT_INTERNAL, NOT_STAFF, ownerOrgIds, removeAdmin, toCsv, LastAdminError, type AdminCtx } from "./admin.service.js";
import type { Auth } from "./auth.js";
import { sendMail } from "./mail.js";
import { CRAWL_QUEUE, type CrawlQueue } from "./queue.js";
import { effectiveLimits, orgUsage, planOf } from "./usage.js";
import { workspaceTrial } from "./trial.js";
import { AUTH, PG_POOL } from "./tenant.js";
import { statfs } from "node:fs/promises";

const pepper = () => process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-licence-pepper";
const like = (q?: string) => (q?.trim() ? `%${q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const num = (v: unknown, d: number, min: number, max: number) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : d; };
const DAYS = 30;
const dayKey = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
const lastDays = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));
const series = (rows: { d: unknown; n: unknown }[]) => { const m = new Map(rows.map((r) => [dayKey(r.d), Number(r.n)])); return lastDays(DAYS).map((day) => ({ day, n: m.get(day) ?? 0 })); };
type CrawlDay = { d: unknown; n: number; pages: number; failed: number };

@Controller("api/admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(CRAWL_QUEUE) private readonly crawlQueue: CrawlQueue,
    @Inject(QUEUE_ADMIN) private readonly queues: QueueAdmin,
  ) {}

  // ---------------------------------------------------------------- me
  @Get("me")
  async me(@Adm() a: AdminCtx) { return { email: a.email, admin: true, require2fa: process.env.ADMIN_REQUIRE_2FA !== "0" }; }

  // ---------------------------------------------------------------- dashboard
  private perOrg() {
    return cached("dash-orgs", 60_000, async () => { const owners = await ownerOrgIds(this.pool); return eachOrg(this.pool, async (db) => {
      const one = async (sql: string) => (await db.query(sql)).rows[0];
      return {
        crawls: (await db.query("SELECT created_at::date AS d, count(*)::int AS n, coalesce(sum(pages_crawled),0)::int AS pages, count(*) FILTER (WHERE status = 'failed')::int AS failed FROM crawl_runs WHERE created_at > now() - interval '30 days' GROUP BY 1")).rows as CrawlDay[],
        rank24h: Number((await one("SELECT count(*) AS n FROM observations WHERE subject_type = 'keyword_rank' AND retrieved_at >= date_trunc('day', now())")).n),
        ai24h: Number((await one("SELECT count(*) AS n FROM ai_answers WHERE observed_at >= date_trunc('day', now())")).n),
        spendMonth: Number((await one("SELECT coalesce(sum(cost_usd),0) AS s FROM usage_ledger WHERE created_at >= date_trunc('month', now())")).s),
        budget: await one("SELECT coalesce(sum(cap_units),0)::float AS cap, coalesce(sum(used_units),0)::float AS used FROM budgets WHERE month = date_trunc('month', now())::date") as { cap: number; used: number },
        failedRuns: (await db.query("SELECT id, failure_reason, created_at FROM crawl_runs WHERE status = 'failed' ORDER BY created_at DESC LIMIT 5")).rows as { id: string; failure_reason: string | null; created_at: Date }[],
      };
    }, (await listOrgs(this.pool)).filter((o) => !owners.has(o.org_id))); });   // owner workspaces stay out of platform stats
  }

  @Get("dashboard")
  async dashboard() {
    const n = async (sql: string) => Number((await this.pool.query(sql)).rows[0].n);
    const orgs = await this.perOrg();
    const today = new Date().toISOString().slice(0, 10), weekAgo = lastDays(7)[0]!, monthAgo = lastDays(DAYS)[0]!;
    const sumDay = (f: (c: CrawlDay) => number, from: string, to = "9999") => orgs.reduce((s, o) => s + o.data.crawls.filter((c) => dayKey(c.d) >= from && dayKey(c.d) <= to).reduce((x, c) => x + f(c), 0), 0);
    const crawlsWeek = sumDay((c) => c.n, weekAgo), failedWeek = sumDay((c) => c.failed, weekAgo);
    const spendRows = (await this.pool.query("SELECT day, provider, cost_usd::float AS usd FROM provider_spend_daily WHERE day >= (now() - interval '29 days')::date ORDER BY day")).rows;
    const spendMonthRows = (await this.pool.query("SELECT provider, coalesce(sum(cost_usd),0)::float AS usd FROM provider_spend_daily WHERE day >= date_trunc('month', now())::date GROUP BY 1")).rows;
    const caps = (await this.pool.query("SELECT value FROM admin_settings WHERE key LIKE 'provider_cap:%'")).rows;
    return {
      cards: {
        signupsToday: await n(`SELECT count(*) AS n FROM users u WHERE created_at >= date_trunc('day', now()) AND ${NOT_STAFF("u")}`),
        signups7d: await n(`SELECT count(*) AS n FROM users u WHERE created_at >= now() - interval '7 days' AND ${NOT_STAFF("u")}`),
        signups30d: await n(`SELECT count(*) AS n FROM users u WHERE created_at >= now() - interval '30 days' AND ${NOT_STAFF("u")}`),
        activeLicences: await n("SELECT count(*) AS n FROM licences WHERE status = 'redeemed' AND NOT suspended AND expires_at > now() AND NOT EXISTS (SELECT 1 FROM users ru JOIN internal_accounts ia ON ia.email = lower(ru.email) WHERE ru.id = licences.redeemed_by)"),
        expiring14d: await n("SELECT count(*) AS n FROM licences WHERE status = 'redeemed' AND NOT suspended AND expires_at > now() AND expires_at < now() + interval '14 days' AND NOT EXISTS (SELECT 1 FROM users ru JOIN internal_accounts ia ON ia.email = lower(ru.email) WHERE ru.id = licences.redeemed_by)"),
        requestsPending: await n("SELECT count(*) AS n FROM licence_requests WHERE verified_at IS NOT NULL AND licence_id IS NULL AND decided_at IS NULL"),
        activeWorkspaces: orgs.filter((o) => o.data.crawls.length > 0 || o.data.rank24h > 0 || o.data.ai24h > 0).length,
        crawlsToday: sumDay((c) => c.n, today, today),
        pagesCrawled30d: sumDay((c) => c.pages, monthAgo),
        rankChecksToday: orgs.reduce((s, o) => s + o.data.rank24h, 0),
        aiChecksToday: orgs.reduce((s, o) => s + o.data.ai24h, 0),
        providerSpendTodayUsd: spendRows.filter((r) => dayKey(r.day) === today).reduce((s, r) => s + r.usd, 0),
        providerSpendMonthUsd: spendMonthRows.reduce((s, r) => s + r.usd, 0),
        providerBudgetMonthUsd: orgs.reduce((s, o) => s + Number(o.data.budget?.cap ?? 0), 0),
        providerCapMonthUsd: caps.reduce((s, r) => s + Number(r.value || 0), 0),
        errorRate7d: crawlsWeek ? Math.round((failedWeek / crawlsWeek) * 1000) / 10 : null,   // % of crawls in the last 7 days that failed; null = no crawls
      },
      charts: {
        signups: series((await this.pool.query(`SELECT created_at::date AS d, count(*)::int AS n FROM users u WHERE created_at > now() - interval '30 days' AND ${NOT_STAFF("u")} GROUP BY 1`)).rows),
        redemptions: series((await this.pool.query("SELECT redeemed_at::date AS d, count(*)::int AS n FROM licences WHERE redeemed_at > now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM users ru JOIN internal_accounts ia ON ia.email = lower(ru.email) WHERE ru.id = licences.redeemed_by) GROUP BY 1")).rows),
        crawls: lastDays(DAYS).map((day) => ({ day, n: sumDay((c) => c.n, day, day) })),
        spend: lastDays(DAYS).map((day) => ({ day, byProvider: Object.fromEntries(spendRows.filter((r) => dayKey(r.day) === day).map((r) => [r.provider, r.usd])) })),
      },
      tables: {
        latestSignups: (await this.pool.query(`SELECT id, email, created_at, "emailVerified" AS verified FROM users u WHERE ${NOT_STAFF("u")} ORDER BY created_at DESC LIMIT 10`)).rows,
        failedJobs: orgs.flatMap((o) => o.data.failedRuns.map((r) => ({ workspace: o.name, orgId: o.org_id, runId: r.id, reason: r.failure_reason, at: r.created_at }))).sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 10),
        topWorkspacesBySpend: orgs.map((o) => ({ orgId: o.org_id, name: o.name, spendUsd: o.data.spendMonth })).filter((o) => o.spendUsd > 0).sort((a, b) => b.spendUsd - a.spendUsd).slice(0, 10),
      },
    };
  }

  // ---------------------------------------------------------------- users
  @Get("users")
  async users(@Query("q") q?: string, @Query("filter") filter?: string) {
    return (await this.pool.query(
      `SELECT u.id, u.email, u.name, u.created_at, u."emailVerified" AS verified, u."twoFactorEnabled" AS two_factor, u.disabled_at,
              (SELECT max(s."createdAt") FROM session s WHERE s."userId" = u.id) AS last_sign_in,
              (SELECT count(*)::int FROM admin_member_index m WHERE m.user_id = u.id) AS workspaces,
              EXISTS (SELECT 1 FROM admins a WHERE a.email = lower(u.email)) AS is_admin
         FROM users u WHERE ${NOT_INTERNAL("u")} AND ($1::text IS NULL OR u.email ILIKE $1 OR u.name ILIKE $1)
          AND ($2::text IS NULL OR ($2 = 'disabled' AND u.disabled_at IS NOT NULL) OR ($2 = 'unverified' AND NOT u."emailVerified") OR ($2 = 'no2fa' AND NOT u."twoFactorEnabled"))
        ORDER BY u.created_at DESC LIMIT 500`, [like(q), filter ?? null])).rows;
  }

  @Get("users/:id")
  async user(@Param("id", ParseUUIDPipe) id: string) {
    const u = (await this.pool.query(`SELECT id, email, name, created_at, "emailVerified" AS verified, "twoFactorEnabled" AS two_factor, disabled_at FROM users WHERE id = $1`, [id])).rows[0];
    if (!u) throw new NotFoundException("user not found");
    return {
      ...u,
      is_admin: await isAdminEmail(this.pool, u.email),
      workspaces: (await this.pool.query("SELECT o.org_id, o.name, m.role FROM admin_member_index m JOIN admin_org_index o ON o.org_id = m.org_id WHERE m.user_id = $1 ORDER BY o.created_at", [id])).rows,
      sessions: (await this.pool.query(`SELECT id, "createdAt" AS created_at, "expiresAt" AS expires_at, "ipAddress" AS ip, "userAgent" AS agent FROM session WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 20`, [id])).rows,   // never the session token
      lastSignIn: (await this.pool.query(`SELECT max("createdAt") AS t FROM session WHERE "userId" = $1`, [id])).rows[0].t,
      licences: (await this.pool.query("SELECT id, key_hint, batch, status, suspended, redeemed_at, expires_at, org_name, redeemed_org FROM licences WHERE redeemed_by = $1 OR lower(bound_email) = lower($2) ORDER BY created_at DESC LIMIT 20", [id, u.email])).rows,
      emails: (await this.pool.query("SELECT id, kind, subject, status, created_at FROM email_outbox WHERE lower(to_email) = lower($1) ORDER BY created_at DESC LIMIT 30", [u.email])).rows,
      projects: await this.userProjects(id),
    };
  }

  /** Projects of the workspaces this user belongs to (newest first, at most 5 workspaces x 20 projects). */
  private async userProjects(userId: string) {
    const orgs = (await this.pool.query("SELECT o.org_id, o.name FROM admin_member_index m JOIN admin_org_index o ON o.org_id = m.org_id WHERE m.user_id = $1 ORDER BY o.created_at DESC LIMIT 5", [userId])).rows as { org_id: string; name: string }[];
    return (await eachOrg(this.pool, async (db) => (await db.query("SELECT p.id, p.name, p.domain, p.archived_at, (SELECT status FROM crawl_runs c WHERE c.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_crawl_status FROM projects p ORDER BY p.created_at DESC LIMIT 20")).rows, orgs)).flatMap((o) => o.data.map((p: Record<string, unknown>) => ({ ...p, orgId: o.org_id, workspace: o.name })));
  }

  private async userRow(id: string) {
    const u = (await this.pool.query(`SELECT id, email, disabled_at, "emailVerified" AS verified FROM users WHERE id = $1`, [id])).rows[0];
    if (!u) throw new NotFoundException("user not found");
    return u as { id: string; email: string; disabled_at: Date | null; verified: boolean };
  }

  @Post("users/:id/disable") @HttpCode(200)
  async disable(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const u = await this.userRow(id);
    if (id === a.userId) throw new BadRequestException("You cannot disable your own account.");
    await this.pool.query("UPDATE users SET disabled_at = now() WHERE id = $1", [id]);
    const s = await this.pool.query(`DELETE FROM session WHERE "userId" = $1`, [id]);
    await audit(this.pool, a, "user.disable", u.email, { disabled: !!u.disabled_at }, { disabled: true, sessionsRevoked: s.rowCount });
    return { id, disabled: true };
  }

  @Post("users/:id/enable") @HttpCode(200)
  async enable(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const u = await this.userRow(id);
    await this.pool.query("UPDATE users SET disabled_at = NULL WHERE id = $1", [id]);
    await audit(this.pool, a, "user.enable", u.email, { disabled: !!u.disabled_at }, { disabled: false });
    return { id, disabled: false };
  }

  @Post("users/:id/revoke-sessions") @HttpCode(200)
  async revoke(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const u = await this.userRow(id);
    const s = await this.pool.query(`DELETE FROM session WHERE "userId" = $1`, [id]);
    await audit(this.pool, a, "user.revoke_sessions", u.email, { sessions: s.rowCount }, { sessions: 0 });
    return { id, revoked: s.rowCount ?? 0 };
  }

  /** Signs the user out everywhere and emails a reset link (Better Auth reset token, outbox mail). The old password keeps working until they choose a new one. */
  @Post("users/:id/force-reset") @HttpCode(200)
  async forceReset(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const u = await this.userRow(id);
    await this.pool.query(`DELETE FROM session WHERE "userId" = $1`, [id]);
    await this.auth.api.requestPasswordReset({ body: { email: u.email, redirectTo: `${process.env.WEB_URL ?? "http://localhost:3010"}/reset-password` } });
    await audit(this.pool, a, "user.force_reset", u.email);
    return { id, resetEmailQueued: true };
  }

  @Post("users/:id/resend-verification") @HttpCode(200)
  async resend(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const u = await this.userRow(id);
    if (u.verified) throw new ConflictException("This email address is already verified.");
    await this.auth.api.sendVerificationEmail({ body: { email: u.email, callbackURL: `${process.env.WEB_URL ?? "http://localhost:3010"}/dashboard` } });
    await audit(this.pool, a, "user.resend_verification", u.email);
    return { id, sent: true };
  }

  // ---------------------------------------------------------------- workspaces
  private async workspaceRows() {
    const orgs = await listOrgs(this.pool), owners = await ownerOrgIds(this.pool);
    const lic = new Map((await this.pool.query("SELECT redeemed_org, status, suspended, redeemed_at, expires_at, id FROM licences WHERE status = 'redeemed'")).rows.map((r) => [r.redeemed_org as string, r]));
    const ov = new Map((await this.pool.query("SELECT org_id, limits, suspended FROM workspace_overrides")).rows.map((r) => [r.org_id as string, r]));
    const members = new Map((await this.pool.query("SELECT org_id, count(*)::int AS n FROM admin_member_index GROUP BY 1")).rows.map((r) => [r.org_id as string, r.n as number]));
    const usage = new Map((await cached("ws-usage", 30_000, () => eachOrg(this.pool, async (db, o) => ({
      usage: await orgUsage(this.pool, o.org_id),
      spendMonth: Number((await db.query("SELECT coalesce(sum(cost_usd),0) AS s FROM usage_ledger WHERE created_at >= date_trunc('month', now())")).rows[0].s),
      lastActivity: (await db.query("SELECT max(created_at) AS t FROM crawl_runs")).rows[0].t as Date | null,
    }), orgs))).map((r) => [r.org_id, r.data]));
    return Promise.all(orgs.map(async (o) => {
      const l = lic.get(o.org_id), u = usage.get(o.org_id), plan = await planOf(this.pool, o.org_id);
      return { orgId: o.org_id, name: o.name, isDemo: o.is_demo, ownerWorkspace: owners.has(o.org_id), createdAt: o.created_at, members: members.get(o.org_id) ?? 0, licence: l ? { id: l.id as string, ...licenceState(l), expiresAt: l.expires_at as Date } : { state: "none" as const }, suspended: ov.get(o.org_id)?.suspended === true, trial: plan.trial ? { state: plan.trial.state, endsAt: plan.trial.endsAt, daysLeft: plan.trial.daysLeft } : null, limits: plan.limits ?? (await effectiveLimits(this.pool, o.org_id)), limitOverrides: (ov.get(o.org_id)?.limits ?? null) as Record<string, number> | null, usage: u?.usage ?? null, spendMonthUsd: u?.spendMonth ?? 0, lastActivity: u?.lastActivity ?? null };
    }));
  }

  @Get("workspaces")
  async workspaces(@Query("q") q?: string) {
    const rows = await this.workspaceRows();
    const s = q?.trim().toLowerCase();
    return s ? rows.filter((r) => r.name.toLowerCase().includes(s) || r.orgId.startsWith(s)) : rows;
  }

  @Get("workspaces/:id")
  async workspace(@Param("id", ParseUUIDPipe) id: string) {
    const w = (await this.workspaceRows()).find((r) => r.orgId === id);
    if (!w) throw new NotFoundException("workspace not found");
    const members = (await this.pool.query("SELECT m.user_id, m.role, u.email FROM admin_member_index m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 ORDER BY u.email", [id])).rows;
    const inner = await withTenant(id, async (db) => ({
      projects: (await db.query("SELECT p.id, p.name, p.domain, p.archived_at, p.is_demo, (SELECT status FROM crawl_runs c WHERE c.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_crawl_status FROM projects p ORDER BY p.created_at DESC LIMIT 100")).rows,
      recentCrawls: (await db.query("SELECT id, status, pages_crawled, created_at, finished_at, failure_reason FROM crawl_runs ORDER BY created_at DESC LIMIT 10")).rows,
      providerSpend: (await db.query("SELECT provider, coalesce(sum(cost_usd),0)::float AS usd FROM usage_ledger WHERE created_at >= date_trunc('month', now()) GROUP BY 1 ORDER BY 2 DESC")).rows,
    }), this.pool);
    const licences = (await this.pool.query("SELECT id, key_hint, batch, status, suspended, redeemed_at, expires_at FROM licences WHERE redeemed_org = $1 ORDER BY created_at DESC LIMIT 20", [id])).rows;
    const emails = members.length ? (await this.pool.query("SELECT id, to_email, kind, subject, status, created_at FROM email_outbox WHERE lower(to_email) = ANY($1) ORDER BY created_at DESC LIMIT 30", [members.map((m) => String(m.email).toLowerCase())])).rows : [];
    return { ...w, members, ...inner, licences, emails };
  }

  /** Read-only "view as": what the workspace owner sees, produced by SELECTs in a READ ONLY transaction. Logged on every open. Connector tokens are never read. */
  @Get("workspaces/:id/view")
  async viewAs(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const w = (await this.pool.query("SELECT name FROM admin_org_index WHERE org_id = $1", [id])).rows[0];
    if (!w) throw new NotFoundException("workspace not found");
    await audit(this.pool, a, "workspace.view_as", id, undefined, { name: w.name });
    const projects = await withTenant(id, async (db) => {
      await db.query("SET TRANSACTION READ ONLY");
      const ps = (await db.query("SELECT id, name, domain, root_url, is_demo FROM projects WHERE archived_at IS NULL ORDER BY created_at LIMIT 50")).rows;
      const out = [];
      for (const p of ps) {
        out.push({ ...p,
          lastCrawl: (await db.query("SELECT status, pages_crawled, finished_at FROM crawl_runs WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1", [p.id])).rows[0] ?? null,
          keywords: Number((await db.query("SELECT count(*) AS n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1", [p.id])).rows[0].n),
          connectors: (await db.query("SELECT provider, status, last_ok_at FROM connectors WHERE project_id = $1", [p.id])).rows,
        });
      }
      return out;
    }, this.pool);
    return { readOnly: true, orgId: id, name: w.name, projects };
  }

  @Post("workspaces/:id/suspend") @HttpCode(200)
  async suspendWs(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) { return this.setSuspended(a, id, true); }
  @Post("workspaces/:id/unsuspend") @HttpCode(200)
  async unsuspendWs(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) { return this.setSuspended(a, id, false); }
  private async setSuspended(a: AdminCtx, id: string, suspended: boolean) {
    if (!(await this.pool.query("SELECT 1 FROM admin_org_index WHERE org_id = $1", [id])).rows[0]) throw new NotFoundException("workspace not found");
    const before = (await this.pool.query("SELECT suspended FROM workspace_overrides WHERE org_id = $1", [id])).rows[0]?.suspended ?? false;
    await this.pool.query("INSERT INTO workspace_overrides (org_id, suspended, updated_by) VALUES ($1,$2,$3) ON CONFLICT (org_id) DO UPDATE SET suspended = $2, updated_by = $3, updated_at = now()", [id, suspended, a.email]);
    clearAdminCache();
    await audit(this.pool, a, suspended ? "workspace.suspend" : "workspace.unsuspend", id, { suspended: before }, { suspended });
    return { orgId: id, suspended };
  }

  @Post("workspaces/:id/extend") @HttpCode(200)
  async extendWs(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { days?: number }) {
    const days = num(body?.days, LICENCE_DAYS, 1, 365);
    const r = await this.pool.query("UPDATE licences SET expires_at = greatest(expires_at, now()) + make_interval(days => $2), renewal_requested_at = NULL WHERE redeemed_org = $1 AND status = 'redeemed' RETURNING expires_at", [id, days]);
    if (!r.rows[0]) throw new NotFoundException("this workspace has no redeemed licence to extend");
    clearAdminCache();
    await audit(this.pool, a, "workspace.extend", id, undefined, { days, expiresAt: r.rows[0].expires_at });
    return { orgId: id, expiresAt: r.rows[0].expires_at };
  }

  /** Trial licences (global list): who, when it ends, state. */
  @Get("trials")
  async trials() {
    const rows = (await this.pool.query(`SELECT c.id, c.email_norm AS email, c.company_domain, c.started_at, c.ends_at, c.ended_early_at, c.extended_days, u."emailVerified" AS verified, m.org_id, o.name AS org_name
      FROM trial_claims c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN admin_member_index m ON m.user_id = c.user_id AND m.role = 'owner' LEFT JOIN admin_org_index o ON o.org_id = m.org_id ORDER BY c.started_at DESC LIMIT 200`)).rows;
    return rows.map((r) => ({ ...r, ...trialState(r) }));
  }

  private async trialClaimOf(orgId: string) {
    const w = await workspaceTrial(this.pool, orgId);
    if (!w) throw new NotFoundException("this workspace has no trial");
    return w;
  }

  /** Admin-only: users cannot extend. Adds days after the later of now and the current end (reopens an expired or ended trial). Audit-logged. */
  @Post("workspaces/:id/trial/extend") @HttpCode(200)
  async extendTrial(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { days?: number }) {
    const days = num(body?.days, 7, 1, 30), w = await this.trialClaimOf(id);
    const r = await this.pool.query("UPDATE trial_claims SET ends_at = greatest(ends_at, now()) + make_interval(days => $2), ended_early_at = NULL, extended_days = extended_days + $2 WHERE id = $1 RETURNING ends_at", [w.claimId, days]);
    clearAdminCache();
    await audit(this.pool, a, "trial.extend", id, { endsAt: w.info.endsAt, state: w.info.state }, { days, endsAt: r.rows[0].ends_at });
    return { orgId: id, endsAt: r.rows[0].ends_at };
  }

  @Post("workspaces/:id/trial/end") @HttpCode(200)
  async endTrial(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const w = await this.trialClaimOf(id);
    await this.pool.query("UPDATE trial_claims SET ended_early_at = coalesce(ended_early_at, now()) WHERE id = $1", [w.claimId]);
    clearAdminCache();
    await audit(this.pool, a, "trial.end_early", id, { endsAt: w.info.endsAt, state: w.info.state }, { ended: true });
    return { orgId: id, ended: true };
  }

  @Put("workspaces/:id/limits")
  async setLimits(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    if (!(await this.pool.query("SELECT 1 FROM admin_org_index WHERE org_id = $1", [id])).rows[0]) throw new NotFoundException("workspace not found");
    const next: Record<string, number> = {};
    for (const k of Object.keys(LICENCE_LIMITS)) {
      const v = body?.[k];
      if (v === undefined || v === null || v === "") continue;
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 1_000_000) throw new BadRequestException(`${k} must be a whole number from 0 to 1,000,000`);
      next[k] = v;
    }
    const before = (await this.pool.query("SELECT limits FROM workspace_overrides WHERE org_id = $1", [id])).rows[0]?.limits ?? null;
    const value = Object.keys(next).length ? next : null;
    await this.pool.query("INSERT INTO workspace_overrides (org_id, limits, updated_by) VALUES ($1,$2,$3) ON CONFLICT (org_id) DO UPDATE SET limits = $2, updated_by = $3, updated_at = now()", [id, value && JSON.stringify(value), a.email]);
    clearAdminCache();
    await audit(this.pool, a, "workspace.limits", id, before, value);
    return { orgId: id, limits: await effectiveLimits(this.pool, id), overrides: value };
  }

  // ---------------------------------------------------------------- licences (create/revoke/extend/suspend live in LicenceController)
  @Get("licences/export.csv") @Header("content-type", "text/csv; charset=utf-8")
  async licencesCsv(@Adm() a: AdminCtx, @Query("batch") batch?: string) {
    const rows = (await this.pool.query(
      `SELECT l.key_hint, l.batch, l.bound_email, l.bound_domain, l.status, l.suspended, l.duration_days, l.created_at, l.redeemed_at, l.expires_at, l.org_name, u.email AS redeemed_by
         FROM licences l LEFT JOIN users u ON u.id = l.redeemed_by WHERE ($1::text IS NULL OR l.batch = $1) ORDER BY l.created_at DESC LIMIT 5000`, [batch ?? null])).rows;
    await audit(this.pool, a, "licence.export", batch ?? "all", undefined, { rows: rows.length });
    return toCsv(["key_hint", "batch", "bound_email", "bound_domain", "status", "suspended", "duration_days", "created_at", "redeemed_at", "expires_at", "org_name", "redeemed_by"], rows);
  }

  @Get("licences/batches")
  async batches() { return (await this.pool.query("SELECT batch, count(*)::int AS total, count(*) FILTER (WHERE status = 'redeemed')::int AS redeemed, min(created_at) AS created_at FROM licences GROUP BY batch ORDER BY min(created_at) DESC LIMIT 200")).rows; }

  @Get("licences/history")
  async history() { return (await this.pool.query(`SELECT l.id, l.key_hint, l.batch, l.redeemed_at, l.expires_at, l.org_name, l.redeemed_org, u.email AS redeemed_by FROM licences l LEFT JOIN users u ON u.id = l.redeemed_by WHERE l.redeemed_at IS NOT NULL AND (u.id IS NULL OR ${NOT_INTERNAL("u")}) ORDER BY l.redeemed_at DESC LIMIT 500`)).rows; }

  @Post("licences/:id/bind") @HttpCode(200)
  async bind(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { email?: string; domain?: string }) {
    const email = body?.email?.trim().toLowerCase() || null, domain = body?.domain?.trim().toLowerCase().replace(/^@/, "") || null;
    if (email && !EMAIL_RE.test(email)) throw new BadRequestException("invalid email");
    const before = (await this.pool.query("SELECT bound_email, bound_domain FROM licences WHERE id = $1 AND status = 'unused'", [id])).rows[0];
    if (!before) throw new NotFoundException("only an unused licence can be re-bound");
    await this.pool.query("UPDATE licences SET bound_email = $2, bound_domain = $3 WHERE id = $1", [id, email, domain]);
    await audit(this.pool, a, "licence.bind", id, before, { bound_email: email, bound_domain: domain });
    return { id, bound_email: email, bound_domain: domain };
  }

  // ---------------------------------------------------------------- licence requests
  @Get("requests")
  async requests(@Query("state") state?: string) {
    const rows = (await this.pool.query(
      `SELECT r.id, r.email, r.company, r.company_domain, r.site, r.note, r.locale, r.created_at, r.verified_at, r.licence_id, r.decided_at, r.decided_by, r.reject_reason,
              CASE WHEN r.licence_id IS NOT NULL THEN 'approved' WHEN r.decided_at IS NOT NULL THEN 'rejected' WHEN r.verified_at IS NOT NULL THEN 'pending' ELSE 'unverified' END AS state
         FROM licence_requests r ORDER BY r.created_at DESC LIMIT 500`)).rows;
    return state ? rows.filter((r) => r.state === state) : rows;
  }

  @Post("requests/:id/approve") @HttpCode(200)
  async approve(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const r = (await c.query("SELECT * FROM licence_requests WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!r) throw new NotFoundException("request not found");
      if (r.licence_id) throw new ConflictException("This request was already approved.");
      const key = generateLicenceKey();
      const lic = (await c.query("INSERT INTO licences (key_hash, key_hint, batch, bound_email, duration_days) VALUES ($1,$2,'public-signup',$3,$4) RETURNING id", [hashLicenceKey(key, pepper()), key.slice(-4), r.email, LICENCE_DAYS])).rows[0];
      await c.query("UPDATE licence_requests SET verified_at = coalesce(verified_at, now()), licence_id = $2, decided_at = now(), decided_by = $3, reject_reason = NULL WHERE id = $1", [id, lic.id, a.email]);
      await audit(c, a, "licence_request.approve", r.email, { state: r.decided_at ? "rejected" : "pending" }, { licenceId: lic.id });
      await c.query("COMMIT");
      const sent = await sendMail(this.pool, { to: r.email, kind: "licence", subject: "Your free DDSEO licence key", body: `Your licence key: ${key}\n\nSign in, open Settings, then Plan, and enter it. It gives you ${LICENCE_DAYS} days.`, dedupeKey: `licence:${lic.id}` });
      // The key comes back here only when the email could not be delivered, so the admin can pass it on by hand. It is not stored in plain text.
      return { id, approved: true, emailed: sent === "sent", ...(sent === "sent" ? {} : { key }) };
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }

  @Post("requests/:id/reject") @HttpCode(200)
  async reject(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { reason?: string }) {
    const reason = body?.reason?.trim().slice(0, 500);
    if (!reason) throw new BadRequestException("A reason is required.");
    const r = (await this.pool.query("UPDATE licence_requests SET decided_at = now(), decided_by = $2, reject_reason = $3 WHERE id = $1 AND licence_id IS NULL RETURNING email", [id, a.email, reason])).rows[0];
    if (!r) throw new NotFoundException("request not found or already approved");
    await sendMail(this.pool, { to: r.email, kind: "licence_rejected", subject: "About your DDSEO licence request", body: `We could not approve your free licence request.\n\nReason: ${reason}\n\nYou can reply to this email if you think this is a mistake.`, dedupeKey: `licence_rejected:${id}` });
    await audit(this.pool, a, "licence_request.reject", r.email, undefined, { reason });
    return { id, rejected: true };
  }

  // ---------------------------------------------------------------- projects
  @Get("projects")
  async projects(@Query("q") q?: string) {
    const all = (await cached("adm-projects", 30_000, () => eachOrg(this.pool, async (db) => (await db.query(
      `SELECT p.id, p.name, p.domain, p.is_demo, p.archived_at, p.created_at,
              (SELECT status FROM crawl_runs c WHERE c.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_status,
              (SELECT coalesce(finished_at, created_at) FROM crawl_runs c WHERE c.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_crawl_at,
              (SELECT failure_reason FROM crawl_runs c WHERE c.project_id = p.id AND status = 'failed' ORDER BY created_at DESC LIMIT 1) AS last_failure,
              (SELECT count(*)::int FROM crawl_runs c WHERE c.project_id = p.id AND status = 'failed' AND created_at > now() - interval '30 days') AS failures_30d
         FROM projects p ORDER BY p.created_at DESC LIMIT 200`)).rows))).flatMap((o) => o.data.map((p: Record<string, unknown>) => ({ ...p, orgId: o.org_id, workspace: o.name }))) as Record<string, unknown>[];
    const s = q?.trim().toLowerCase();
    return s ? all.filter((p) => String(p.domain).toLowerCase().includes(s) || String(p.workspace).toLowerCase().includes(s) || String(p.name).toLowerCase().includes(s)) : all;
  }

  @Post("projects/:orgId/:projectId/recrawl") @HttpCode(200)
  async recrawl(@Adm() a: AdminCtx, @Param("orgId", ParseUUIDPipe) orgId: string, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const runId = await withTenant(orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found or archived");
      return (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth) VALUES ($1,$2,$3,100,5) RETURNING id", [orgId, projectId, RULESET_VERSION])).rows[0].id as string;
    }, this.pool);
    await this.crawlQueue.enqueue({ orgId, runId });
    clearAdminCache();
    await audit(this.pool, a, "project.recrawl", projectId, undefined, { orgId, runId });
    return { runId };
  }

  @Post("projects/:orgId/:projectId/archive") @HttpCode(200)
  async archiveProject(@Adm() a: AdminCtx, @Param("orgId", ParseUUIDPipe) orgId: string, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const row = await withTenant(orgId, async (db) => (await db.query("UPDATE projects SET archived_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id", [projectId])).rows[0], this.pool);
    if (!row) throw new NotFoundException("project not found or already archived");
    clearAdminCache();
    await audit(this.pool, a, "project.archive", projectId, { archived: false }, { archived: true, orgId });
    return { id: projectId, archived: true };
  }

  // ---------------------------------------------------------------- jobs and queues
  @Get("queues")
  async queueList() {
    const queues = await Promise.all(ADMIN_QUEUE_NAMES.map(async (name) => ({ name, ...(await this.queues.counts(name).catch(() => null)) })));
    const stuck = (await eachOrg(this.pool, async (db) => (await db.query(
      "SELECT id, project_id, started_at, last_progress_at FROM crawl_runs WHERE status = 'running' AND coalesce(last_progress_at, started_at, created_at) < now() - interval '10 minutes' LIMIT 20")).rows)).flatMap((o) => o.data.map((r: Record<string, unknown>) => ({ ...r, orgId: o.org_id, workspace: o.name })));
    return { queues, stuckCrawls: stuck };
  }

  private qname(name: string) { if (!(ADMIN_QUEUE_NAMES as readonly string[]).includes(name)) throw new NotFoundException("unknown queue"); return name; }

  @Get("queues/:name/failed")
  async failedJobs(@Param("name") name: string) { return this.queues.failed(this.qname(name), 25); }

  @Post("queues/:name/pause") @HttpCode(200)
  async pauseQ(@Adm() a: AdminCtx, @Param("name") name: string) { await this.queues.pause(this.qname(name)); await audit(this.pool, a, "queue.pause", name); return { name, paused: true }; }
  @Post("queues/:name/resume") @HttpCode(200)
  async resumeQ(@Adm() a: AdminCtx, @Param("name") name: string) { await this.queues.resume(this.qname(name)); await audit(this.pool, a, "queue.resume", name); return { name, paused: false }; }

  @Post("queues/:name/jobs/:id/retry") @HttpCode(200)
  async retryJob(@Adm() a: AdminCtx, @Param("name") name: string, @Param("id") id: string) {
    if (!(await this.queues.retry(this.qname(name), id))) throw new NotFoundException("job not found");
    await audit(this.pool, a, "queue.job_retry", `${name}/${id}`);
    return { name, id, retried: true };
  }
  @Post("queues/:name/jobs/:id/remove") @HttpCode(200)
  async removeJob(@Adm() a: AdminCtx, @Param("name") name: string, @Param("id") id: string) {
    if (!(await this.queues.remove(this.qname(name), id))) throw new NotFoundException("job not found");
    await audit(this.pool, a, "queue.job_remove", `${name}/${id}`);
    return { name, id, removed: true };
  }

  // ---------------------------------------------------------------- providers
  @Get("providers")
  async providers() {
    const st = new Map((await this.pool.query("SELECT key, value FROM admin_settings WHERE key LIKE 'provider_%'")).rows.map((r) => [r.key as string, r.value]));
    const month = new Map((await this.pool.query("SELECT provider, sum(cost_usd)::float AS usd, sum(calls)::int AS calls FROM provider_spend_daily WHERE day >= date_trunc('month', now())::date GROUP BY 1")).rows.map((r) => [r.provider as string, r]));
    const today = new Map((await this.pool.query("SELECT provider, sum(cost_usd)::float AS usd FROM provider_spend_daily WHERE day = (now() AT TIME ZONE 'UTC')::date GROUP BY 1")).rows.map((r) => [r.provider as string, r.usd as number]));
    const mailFail = (await this.pool.query("SELECT created_at FROM email_outbox WHERE status = 'failed' ORDER BY created_at DESC LIMIT 1")).rows[0];
    return PROVIDERS.map((p) => {
      const configured = p.env.every((k) => !!process.env[k]);
      return {
        id: p.id, label: p.label, status: configured ? "configured" : "not_configured", needs: configured ? [] : p.env,   // names of missing variables only, never values
        enabled: st.get(`provider_off:${p.id}`) !== true, capUsd: st.get(`provider_cap:${p.id}`) ?? null,
        spendTodayUsd: today.get(p.id) ?? 0, spendMonthUsd: month.get(p.id)?.usd ?? 0, callsMonth: month.get(p.id)?.calls ?? 0,
        lastError: (st.get(`provider_error:${p.id}`) as string | undefined) ?? (p.id === "resend" && mailFail ? `an email failed to send on ${new Date(mailFail.created_at).toISOString().slice(0, 10)}` : null),
      };
    });
  }

  @Put("providers/:id")
  async setProvider(@Adm() a: AdminCtx, @Param("id") id: string, @Body() body: { capUsd?: number | null; enabled?: boolean }) {
    if (!PROVIDERS.some((p) => p.id === id)) throw new NotFoundException("unknown provider");
    const get = async (k: string) => (await this.pool.query("SELECT value FROM admin_settings WHERE key = $1", [k])).rows[0]?.value;
    const before = { enabled: (await get(`provider_off:${id}`)) !== true, capUsd: (await get(`provider_cap:${id}`)) ?? null };
    const set = (key: string, v: unknown) => this.pool.query("INSERT INTO admin_settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = now()", [key, JSON.stringify(v), a.email]);
    if (body?.enabled !== undefined) {
      if (typeof body.enabled !== "boolean") throw new BadRequestException("enabled must be true or false");
      if (body.enabled) await this.pool.query("DELETE FROM admin_settings WHERE key = $1", [`provider_off:${id}`]); else await set(`provider_off:${id}`, true);
    }
    if (body?.capUsd !== undefined) {
      if (body.capUsd === null) await this.pool.query("DELETE FROM admin_settings WHERE key = $1", [`provider_cap:${id}`]);
      else if (typeof body.capUsd !== "number" || !(body.capUsd > 0) || body.capUsd > 1_000_000) throw new BadRequestException("capUsd must be a positive number or null");
      else await set(`provider_cap:${id}`, body.capUsd);
    }
    const after = { enabled: body?.enabled ?? before.enabled, capUsd: body?.capUsd === undefined ? before.capUsd : body.capUsd };
    await audit(this.pool, a, "provider.update", id, before, after);
    return { id, ...after };
  }

  // ---------------------------------------------------------------- system health
  @Get("system")
  async system() {
    const snap = (await this.pool.query("SELECT value, updated_at FROM admin_settings WHERE key = 'system_snapshot'")).rows[0];
    const rd = await this.queues.redisInfo();
    let disk: { freeBytes: number; totalBytes: number } | null = null;
    try { const s = await statfs(process.cwd()); disk = { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) }; } catch { /* not available on this platform */ }
    const db = (await this.pool.query("SELECT pg_database_size(current_database())::float AS bytes, (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections")).rows[0];
    const sv = (snap?.value ?? {}) as { containers?: unknown; deploy?: unknown; backup?: unknown; restoreDrill?: unknown; release?: string };
    return {
      release: process.env.RELEASE_SHA ?? process.env.DDSEO_TAG ?? sv.release ?? "dev",
      process: { uptimeSec: Math.round(process.uptime()), rssBytes: process.memoryUsage().rss, node: process.version },
      database: { sizeBytes: db.bytes, connections: db.connections },
      redis: rd ? { usedMemoryBytes: Number(rd.used_memory ?? 0), peakBytes: Number(rd.used_memory_peak ?? 0), maxBytes: Number(rd.maxmemory ?? 0) || null } : null,
      disk,
      // Containers, last deploy, backup and restore drill are written by host scripts (infra/scripts/record-status.sh); null = nothing recorded yet.
      containers: sv.containers ?? null, lastDeploy: sv.deploy ?? null, lastBackup: sv.backup ?? null, lastRestoreDrill: sv.restoreDrill ?? null,
      snapshotAt: snap?.updated_at ?? null,
    };
  }

  // ---------------------------------------------------------------- emails
  @Get("emails")
  async emails(@Query("status") status?: string, @Query("q") q?: string) {
    // The body is never returned: licence emails contain the key in plain text.
    return (await this.pool.query("SELECT id, to_email, kind, subject, status, created_at, sent_at FROM email_outbox WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR to_email ILIKE $2 OR kind ILIKE $2) ORDER BY created_at DESC LIMIT 300", [status || null, like(q)])).rows;
  }

  @Get("emails/templates")
  emailTemplates() {
    const s = { name: "Example Co", date: "2027-01-15", key: "DDSEO-XXXX-XXXX-XXXX", link: "https://ddotsseo.com/..." };
    return [
      { kind: "verify", subject: "Confirm your email for your free DDSEO licence", body: `Confirm your email to receive your free DDSEO licence key (valid 48 hours):\n\n${s.link}` },
      { kind: "licence", subject: "Your free DDSEO licence key", body: `Your licence key: ${s.key}\n\nSign in, open Settings, then Plan, and enter it. It gives you ${LICENCE_DAYS} days.` },
      { kind: "licence_rejected", subject: "About your DDSEO licence request", body: "We could not approve your free licence request.\n\nReason: (the reason you enter)" },
      { kind: "redeemed", subject: "Your DDSEO licence is active", body: `The licence for ${s.name} is active for ${LICENCE_DAYS} days, until ${s.date}.` },
      { kind: "reminder_75", subject: "Your DDSEO licence ends in about 15 days", body: `Your licence for ${s.name} ends in about 15 days. Open Licence in DDSEO and request a renewal to keep full access.` },
      { kind: "reminder_88", subject: "Your DDSEO licence ends in 2 days", body: `Your licence for ${s.name} ends in 2 days. After that the workspace becomes read-only; your data is kept for 30 days.` },
      { kind: "expired", subject: "Your DDSEO licence has ended", body: `Your licence for ${s.name} has ended. The workspace is read-only and your data will be deleted 30 days after expiry unless the licence is renewed.` },
      { kind: "deletion_notice", subject: "Your DDSEO data will be deleted in 5 days", body: `Your licence for ${s.name} ended. Its data will be deleted on ${s.date} unless the licence is renewed.` },
    ];
  }

  @Post("emails/test") @HttpCode(200)
  async testEmail(@Adm() a: AdminCtx, @Body() body: { to?: string }) {
    const to = body?.to?.trim().toLowerCase() || a.email;
    if (!EMAIL_RE.test(to) || to.length > 254) throw new BadRequestException("invalid email");
    const status = await sendMail(this.pool, { to, kind: "test", subject: "DDSEO test email", body: "This is a test email from the DDSEO admin panel." });
    await audit(this.pool, a, "email.test", to, undefined, { status });
    return { to, status };
  }

  // ---------------------------------------------------------------- settings and flags
  @Get("settings")
  async settings() { return { values: await getSettings(this.pool), defaults: SETTING_DEFAULTS }; }

  @Put("settings")
  async setSetting(@Adm() a: AdminCtx, @Body() body: { key?: string; value?: unknown }) {
    const key = body?.key as keyof typeof SETTING_DEFAULTS;
    if (!key || !(key in SETTING_DEFAULTS)) throw new BadRequestException("unknown setting");
    const def = SETTING_DEFAULTS[key];
    if (typeof body.value !== typeof def) throw new BadRequestException(`${key} must be a ${typeof def}`);
    if (typeof body.value === "string" && (body.value.length > 400 || /<\s*script/i.test(body.value))) throw new BadRequestException("text too long or not allowed");
    if (key === "notify_email" && body.value && !EMAIL_RE.test(body.value as string)) throw new BadRequestException("enter one valid email address, or leave it empty");
    if (key === "whatsapp_number" && body.value && !/^\+?[0-9]{7,15}$/.test(body.value as string)) throw new BadRequestException("enter digits only, with an optional leading +");
    const before = (await getSettings(this.pool))[key];
    await this.pool.query("INSERT INTO admin_settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = now()", [key, JSON.stringify(body.value), a.email]);
    await audit(this.pool, a, "setting.update", key, before, body.value);
    return { key, value: body.value };
  }

  // ---------------------------------------------------------------- admins
  @Get("admins")
  async admins() {
    const rows = (await this.pool.query(`SELECT a.email, a.added_by, a.created_at, u.id AS user_id, u."twoFactorEnabled" AS two_factor FROM admins a LEFT JOIN users u ON lower(u.email) = a.email ORDER BY a.created_at`)).rows;
    return { admins: rows, bootstrapFallback: rows.length ? [] : (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) };
  }

  @Post("admins") @HttpCode(200)
  async addAdminRoute(@Adm() a: AdminCtx, @Body() body: { email?: string }) {
    const email = body?.email?.trim().toLowerCase() ?? "";
    if (!EMAIL_RE.test(email) || email.length > 254) throw new BadRequestException("invalid email");
    // The first table row also records the bootstrap admins, so switching from ADMIN_EMAILS to the table cannot lock anyone out.
    if (!(await this.pool.query("SELECT 1 FROM admins LIMIT 1")).rows[0]) for (const e of (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) await addAdmin(this.pool, a, e);
    return { email, added: await addAdmin(this.pool, a, email) };
  }

  @Delete("admins/:email") @HttpCode(200)
  async removeAdminRoute(@Adm() a: AdminCtx, @Param("email") email: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      let removed: boolean;
      try { removed = await removeAdmin(c, a, email); } catch (e) { await c.query("ROLLBACK"); if (e instanceof LastAdminError) throw new ConflictException(e.message); throw e; }
      if (!removed) { await c.query("ROLLBACK"); throw new NotFoundException("admin not found"); }
      await c.query("COMMIT");
      return { email: email.toLowerCase(), removed: true };
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }

  // ---------------------------------------------------------------- audit log
  private auditRows(f: { actor?: string; action?: string; target?: string; from?: string; to?: string }, limit: number, offset: number) {
    return this.pool.query(
      `SELECT id, at, actor_email, action, target, before, after, ip FROM admin_audit_log
        WHERE ($1::text IS NULL OR actor_email ILIKE $1) AND ($2::text IS NULL OR action ILIKE $2) AND ($3::text IS NULL OR target ILIKE $3)
          AND ($4::timestamptz IS NULL OR at >= $4) AND ($5::timestamptz IS NULL OR at < $5)
        ORDER BY id DESC LIMIT $6 OFFSET $7`, [like(f.actor), like(f.action), like(f.target), f.from || null, f.to || null, limit, offset]).then((r) => r.rows);
  }

  @Get("audit")
  async auditList(@Query() f: { actor?: string; action?: string; target?: string; from?: string; to?: string; limit?: string; offset?: string }) {
    return this.auditRows(f, num(f.limit, 100, 1, 500), num(f.offset, 0, 0, 1_000_000)).catch(() => { throw new BadRequestException("invalid filter"); });
  }

  @Get("audit.csv") @Header("content-type", "text/csv; charset=utf-8")
  async auditCsv(@Adm() a: AdminCtx, @Query() f: { actor?: string; action?: string; target?: string; from?: string; to?: string }) {
    const rows = await this.auditRows(f, 5000, 0).catch(() => { throw new BadRequestException("invalid filter"); });
    await audit(this.pool, a, "audit.export", null, undefined, { rows: rows.length });
    return toCsv(["id", "at", "actor_email", "action", "target", "before", "after", "ip"], rows);
  }
}
