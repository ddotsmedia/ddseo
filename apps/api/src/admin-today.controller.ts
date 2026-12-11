import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type pg from "pg";
import { AdminGuard, Adm } from "./admin.guard.js";
import { ADMIN_LIMITER, NOT_INTERNAL, audit, cached, eachOrg, type AdminCtx } from "./admin.service.js";
import { outreachLink, prefillSite } from "@ddseo/shared";
import { sendMail } from "./mail.js";
import { PG_POOL } from "./tenant.js";

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
const NOT_INTERNAL_LIC = (a: string) => `NOT EXISTS (SELECT 1 FROM users ru JOIN internal_accounts ia ON ia.email = lower(ru.email) WHERE ru.id = ${a}.redeemed_by)`;
interface FailedCrawl { run_id: string; project_id: string; project: string; domain: string; status: string; failure_reason: string | null; created_at: Date; orgId: string; workspace: string }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Plain-language emails an admin can send to a user from their detail page. {name} is replaced; custom text is sent as typed. */
export const USER_EMAIL_TEMPLATES: { id: string; en: { subject: string; body: string }; ar: { subject: string; body: string } }[] = [
  { id: "welcome", en: { subject: "Welcome to DDSEO", body: "Hi {name},\n\nWelcome to DDSEO. Enter your website and we will run a first check. If you need anything, just reply to this email." }, ar: { subject: "أهلاً بك في DDSEO", body: "مرحباً {name}،\n\nأهلاً بك في DDSEO. أدخل موقعك وسنجري أول فحص. إن احتجت أي مساعدة، ردّ على هذه الرسالة." } },
  { id: "followup", en: { subject: "How is your DDSEO setup going?", body: "Hi {name},\n\nWe saw you signed up. Do you need help running your first check or reading the results? Reply and we will help." }, ar: { subject: "كيف تسير تجربتك مع DDSEO؟", body: "مرحباً {name}،\n\nلاحظنا تسجيلك. هل تحتاج مساعدة في أول فحص أو في قراءة النتائج؟ ردّ علينا وسنساعدك." } },
  { id: "expiring", en: { subject: "Your DDSEO licence ends soon", body: "Hi {name},\n\nYour DDSEO Growth licence ends soon. Reply to this email if you want it extended." }, ar: { subject: "ينتهي ترخيص DDSEO قريباً", body: "مرحباً {name}،\n\nينتهي ترخيص DDSEO Growth قريباً. ردّ على هذه الرسالة إن رغبت بتمديده." } },
  { id: "custom", en: { subject: "", body: "" }, ar: { subject: "", body: "" } },
];

/** Admin "Today" inbox, global search, notification bell, per-user email and activity. Same guard as the rest of the admin API. */
@Controller("api/admin")
@UseGuards(AdminGuard)
export class AdminTodayController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  /** Projects whose NEWEST run failed in the last 14 days; a later successful run closes the item. */
  private async failedCrawls(): Promise<FailedCrawl[]> {
    return (await cached("today-failed", 30_000, () => eachOrg(this.pool, async (db) => (await db.query(
      `SELECT * FROM (SELECT DISTINCT ON (c.project_id) c.id AS run_id, c.project_id, p.name AS project, p.domain, c.status, c.failure_reason, c.created_at
         FROM crawl_runs c JOIN projects p ON p.id = c.project_id AND p.archived_at IS NULL
        WHERE c.created_at > now() - interval '14 days' ORDER BY c.project_id, c.created_at DESC) x WHERE x.status = 'failed'`)).rows as Omit<FailedCrawl, "orgId" | "workspace">[])))
      .flatMap((o) => o.data.map((r) => ({ ...r, orgId: o.org_id, workspace: o.name })))
      .sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at));
  }

  /** The inbox: things that need a human today. Each item carries the ids the one-click actions need. */
  @Get("today")
  async today() {
    const requests = (await this.pool.query("SELECT id, email, company, site, created_at FROM licence_requests WHERE verified_at IS NOT NULL AND licence_id IS NULL AND decided_at IS NULL ORDER BY created_at LIMIT 50")).rows;
    const unverified = Number((await this.pool.query("SELECT count(*) AS n FROM licence_requests WHERE verified_at IS NULL AND licence_id IS NULL AND decided_at IS NULL AND expires_at > now()")).rows[0].n);
    const failed = (await this.failedCrawls()).slice(0, 20);
    const expiring = (await this.pool.query(
      `SELECT l.id, l.redeemed_org AS org_id, l.org_name AS workspace, l.expires_at, l.redeemed_by AS user_id, u.email, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (l.expires_at - now())) / 86400))::int AS days_left
         FROM licences l LEFT JOIN users u ON u.id = l.redeemed_by
        WHERE l.status = 'redeemed' AND NOT l.suspended AND l.expires_at > now() AND l.expires_at < now() + interval '14 days' AND ${NOT_INTERNAL_LIC("l")} ORDER BY l.expires_at LIMIT 50`)).rows;
    const signups = (await this.pool.query(`SELECT u.id, u.email, u.created_at, u."emailVerified" AS verified FROM users u WHERE u.created_at > now() - interval '7 days' AND ${NOT_INTERNAL("u")} ORDER BY u.created_at DESC LIMIT 20`)).rows;
    return { requests, unverifiedRequests: unverified, failed, expiring, signups, counts: { requests: requests.length, failed: failed.length, expiring: expiring.length, signups: signups.length } };
  }

  /** Bell: counts and the newest few items; the browser remembers which ones were already seen. */
  @Get("notifications")
  async notifications() {
    const t = await this.today();
    const items = [
      ...t.requests.slice(-5).reverse().map((r) => ({ id: `req:${r.id}`, kind: "request", title: r.email, at: r.created_at, href: "/admin" })),
      ...t.failed.slice(0, 5).map((f) => ({ id: `fail:${f.run_id}`, kind: "failed", title: `${f.domain}`, at: f.created_at, href: "/admin" })),
      ...t.expiring.slice(0, 5).map((e) => ({ id: `exp:${e.id}`, kind: "expiring", title: e.workspace ?? e.email, at: e.expires_at, href: "/admin" })),
    ];
    return { counts: t.counts, total: t.counts.requests + t.counts.failed + t.counts.expiring, items };
  }

  /** One search box for everything. Quick actions are listed per result; the browser runs them through the normal admin routes. */
  @Get("search")
  async search(@Query("q") q?: string) {
    const s = (q ?? "").trim().slice(0, 80);
    if (s.length < 2) return { results: [] };
    const p = like(s), lc = s.toLowerCase();
    const results: { type: string; id: string; title: string; subtitle?: string; href: string; actions?: { label: string; path: string; method?: string; body?: Record<string, unknown>; destructive?: boolean }[] }[] = [];
    for (const u of (await this.pool.query(`SELECT u.id, u.email, u.name FROM users u WHERE ${NOT_INTERNAL("u")} AND (u.email ILIKE $1 OR u.name ILIKE $1) ORDER BY u.created_at DESC LIMIT 6`, [p])).rows)
      results.push({ type: "user", id: u.id, title: u.email, subtitle: u.name ?? undefined, href: `/admin/users/${u.id}`, actions: [{ label: "Email", path: `/admin/users/${u.id}?tab=emails` }] });
    for (const w of (await this.pool.query("SELECT org_id, name FROM admin_org_index WHERE name ILIKE $1 OR org_id::text LIKE $2 ORDER BY created_at DESC LIMIT 6", [p, `${lc.replace(/[^0-9a-f-]/g, "")}%`])).rows)
      results.push({ type: "workspace", id: w.org_id, title: w.name, href: `/admin/workspaces/${w.org_id}`, actions: [{ label: "Extend 30 days", path: `/api/admin/workspaces/${w.org_id}/extend`, body: { days: 30 } }] });
    for (const r of (await this.pool.query("SELECT id, email, company, site, licence_id, decided_at, verified_at FROM licence_requests WHERE email ILIKE $1 OR company ILIKE $1 OR site ILIKE $1 ORDER BY created_at DESC LIMIT 6", [p])).rows)
      results.push({ type: "request", id: r.id, title: r.email, subtitle: [r.company, r.site].filter(Boolean).join(" · ") || undefined, href: "/admin/requests", actions: r.licence_id || r.decided_at ? [] : [{ label: "Approve", path: `/api/admin/requests/${r.id}/approve` }] });
    for (const l of (await this.pool.query(`SELECT id, key_hint, bound_email, org_name, status FROM licences WHERE ${NOT_INTERNAL_LIC("licences")} AND (key_hint ILIKE $1 OR bound_email ILIKE $1 OR org_name ILIKE $1) ORDER BY created_at DESC LIMIT 6`, [p])).rows)
      results.push({ type: "licence", id: l.id, title: `…${l.key_hint}`, subtitle: [l.org_name, l.bound_email, l.status].filter(Boolean).join(" · "), href: "/admin/licences" });
    const projects = (await cached("search-projects", 60_000, () => eachOrg(this.pool, async (db) => (await db.query("SELECT id, name, domain FROM projects WHERE archived_at IS NULL ORDER BY created_at DESC LIMIT 100")).rows as { id: string; name: string; domain: string }[]))).flatMap((o) => o.data.map((x) => ({ ...x, orgId: o.org_id, workspace: o.name })));
    for (const x of projects.filter((x) => `${x.name} ${x.domain}`.toLowerCase().includes(lc)).slice(0, 6))
      results.push({ type: "project", id: x.id, title: x.domain || x.name, subtitle: x.workspace, href: `/admin/workspaces/${x.orgId}`, actions: [{ label: "Re-crawl", path: `/api/admin/projects/${x.orgId}/${x.id}/recrawl` }] });
    return { results };
  }

  // ---------------------------------------------------------------- per-user email and activity
  @Get("user-email-templates")
  templates() { return USER_EMAIL_TEMPLATES; }

  @Post("users/:id/email") @HttpCode(200)
  async emailUser(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { template?: string; locale?: string; subject?: string; body?: string }) {
    const u = (await this.pool.query("SELECT email, name FROM users WHERE id = $1", [id])).rows[0];
    if (!u) throw new NotFoundException("user not found");
    const tpl = USER_EMAIL_TEMPLATES.find((t) => t.id === body?.template);
    if (!tpl) throw new BadRequestException("choose a template");
    const loc = body?.locale === "ar" ? "ar" : "en";
    const name = (u.name as string | null) || String(u.email).split("@")[0]!;
    const subject = (body?.subject?.trim() || tpl[loc].subject).slice(0, 200), text = (body?.body?.trim() || tpl[loc].body).replace(/\{name\}/g, name).slice(0, 4000);
    if (!subject || !text) throw new BadRequestException("a subject and a message are required");
    if (!EMAIL_RE.test(u.email)) throw new BadRequestException("this user has no valid email");
    const status = await sendMail(this.pool, { to: u.email, kind: `admin_${tpl.id}`, subject, body: text });
    await audit(this.pool, a, "user.email", id, undefined, { template: tpl.id, status });
    return { to: u.email, status };
  }

  /** Recent admin actions about this user / workspace / project (who did what, when). */
  @Get("activity")
  async activity(@Query("target") target?: string, @Query("email") email?: string) {
    const ids = [target, email?.toLowerCase()].filter((x): x is string => !!x && x.length < 200);
    if (!ids.length) throw new BadRequestException("target required");
    return (await this.pool.query("SELECT at, actor_email, action, target, after FROM admin_audit_log WHERE target = ANY($1) OR after->>'orgId' = ANY($1) ORDER BY at DESC LIMIT 50", [ids])).rows;
  }

  // ---------------------------------------------------------------- bulk
  @Post("requests/bulk-approve") @HttpCode(200)
  async bulkApprove(@Adm() a: AdminCtx, @Body() body: { ids?: string[] }) {
    const ids = this.ids(body?.ids);
    const out: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of ids) {
      try { await this.approveOne(a, id); out.push({ id, ok: true }); } catch (e) { out.push({ id, ok: false, error: (e as Error).message }); }
    }
    await audit(this.pool, a, "licence_request.bulk_approve", null, undefined, { count: out.filter((o) => o.ok).length, of: ids.length });
    return { results: out, done: out.filter((o) => o.ok).length };
  }

  @Post("workspaces/bulk-extend") @HttpCode(200)
  async bulkExtend(@Adm() a: AdminCtx, @Body() body: { ids?: string[]; days?: number }) {
    const ids = this.ids(body?.ids);
    const days = Number.isInteger(body?.days) && body!.days! >= 1 && body!.days! <= 365 ? body!.days! : 30;
    let done = 0;
    for (const id of ids) {
      const r = await this.pool.query("UPDATE licences SET expires_at = greatest(expires_at, now()) + make_interval(days => $2), renewal_requested_at = NULL WHERE redeemed_org = $1 AND status = 'redeemed' RETURNING expires_at", [id, days]);
      if (r.rows[0]) { done++; await audit(this.pool, a, "workspace.extend", id, undefined, { days, expiresAt: r.rows[0].expires_at, bulk: true }); }
    }
    return { done, of: ids.length };
  }

  @Post("emails/bulk-resend") @HttpCode(200)
  async bulkResend(@Adm() a: AdminCtx, @Body() body: { ids?: string[] }) {
    const ids = this.ids(body?.ids);
    let done = 0;
    for (const id of ids) {
      const m = (await this.pool.query("SELECT to_email, kind, subject, body FROM email_outbox WHERE id = $1 AND status IN ('failed','no_provider') AND kind <> 'whatsapp'", [id])).rows[0];
      if (!m) continue;
      const st = await sendMail(this.pool, { to: m.to_email, kind: m.kind, subject: m.subject, body: m.body });
      if (st === "sent") { done++; await this.pool.query("UPDATE email_outbox SET status = 'resent' WHERE id = $1", [id]); }
    }
    await audit(this.pool, a, "email.bulk_resend", null, undefined, { done, of: ids.length });
    return { done, of: ids.length };
  }

  private ids(v: unknown): string[] {
    if (!Array.isArray(v) || v.length === 0 || v.length > 100) throw new BadRequestException("choose between 1 and 100 rows");
    const ok = v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x));
    if (ok.length !== v.length) throw new BadRequestException("invalid ids");
    return ok;
  }

  private async approveOne(a: AdminCtx, id: string) {
    const { LICENCE_DAYS, generateLicenceKey, hashLicenceKey } = await import("@ddseo/shared");
    const pepper = process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-licence-pepper";
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const r = (await c.query("SELECT * FROM licence_requests WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!r) throw new NotFoundException("request not found");
      if (r.licence_id) throw new ConflictException("already approved");
      const key = generateLicenceKey();
      const lic = (await c.query("INSERT INTO licences (key_hash, key_hint, batch, bound_email, duration_days) VALUES ($1,$2,'public-signup',$3,$4) RETURNING id", [hashLicenceKey(key, pepper), key.slice(-4), r.email, LICENCE_DAYS])).rows[0];
      await c.query("UPDATE licence_requests SET verified_at = coalesce(verified_at, now()), licence_id = $2, decided_at = now(), decided_by = $3, reject_reason = NULL WHERE id = $1", [id, lic.id, a.email]);
      await audit(c, a, "licence_request.approve", r.email, undefined, { licenceId: lic.id, bulk: true });
      await c.query("COMMIT");
      await sendMail(this.pool, { to: r.email, kind: "licence", subject: "Your free DDSEO licence key", body: `Your licence key: ${key}\n\nSign in, open Settings, then Plan, and enter it. It gives you ${LICENCE_DAYS} days of Growth.`, dedupeKey: `licence:${lic.id}` });
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }

  /** Personalised free-AI-check links for outreach: /free-ai-check?site=example.com with UTM tags. Stateless (nothing is stored about the prospect); rate limited per admin and logged without the site list. */
  @Post("outreach-links") @HttpCode(200)
  async outreachLinks(@Adm() a: AdminCtx, @Body() body: { sites?: string[] | string; campaign?: string; locale?: string }) {
    if (!ADMIN_LIMITER.take(`outreach:${a.userId}`, 20, 3_600_000).ok) throw new BadRequestException("Too many link batches this hour. Try again later.");
    const raw = Array.isArray(body?.sites) ? body!.sites : String(body?.sites ?? "").split(/[s,;]+/);
    const sites = [...new Map(raw.map((x) => String(x).trim()).filter(Boolean).map((x) => [prefillSite(x) ?? x, x] as const)).values()].slice(0, 100);
    if (!sites.length) throw new BadRequestException("Add at least one website.");
    const base = process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com";
    const loc = body?.locale === "ar" ? "ar" : "en", campaign = String(body?.campaign ?? "outreach");
    const links = sites.map((site) => ({ site, url: outreachLink(base, site, loc, campaign) }));
    await audit(this.pool, a, "outreach.links", "free-ai-check", undefined, { count: links.filter((l) => l.url).length, campaign: campaign.slice(0, 40) });
    return { links, invalid: links.filter((l) => !l.url).length };
  }
}

/** Owner-editable list of Google core/spam update dates shown as chart markers. Same guard as the rest of the admin API (admin host only, 2FA). */
@Controller("api/admin/search-updates")
@UseGuards(AdminGuard)
export class AdminSearchUpdatesController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private check(b: { startsOn?: string; name?: string; kind?: string; url?: string | null; notes?: string | null }, partial = false) {
    if (!partial || b.startsOn !== undefined) if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b?.startsOn ?? "")) || Number.isNaN(Date.parse(String(b?.startsOn)))) throw new BadRequestException("startsOn must be a date (YYYY-MM-DD)");
    if (!partial || b.name !== undefined) if (!String(b?.name ?? "").trim() || String(b.name).length > 120) throw new BadRequestException("name required (max 120 chars)");
    if (!partial || b.kind !== undefined) if (!["core", "spam", "helpful_content", "reviews", "other"].includes(String(b?.kind))) throw new BadRequestException("kind must be core, spam, helpful_content, reviews or other");
    if (b.url && !/^https:\/\/[^\s]{3,300}$/.test(b.url)) throw new BadRequestException("url must start with https://");
  }
  @Get() async list() { return (await this.pool.query("SELECT id, starts_on::text AS starts_on, name, kind, url, notes FROM search_updates ORDER BY starts_on DESC, name")).rows; }
  @Post() @HttpCode(201)
  async create(@Adm() a: AdminCtx, @Body() b: { startsOn?: string; name?: string; kind?: string; url?: string | null; notes?: string | null }) {
    this.check(b);
    try {
      const r = (await this.pool.query("INSERT INTO search_updates (starts_on, name, kind, url, notes) VALUES ($1,$2,$3,$4,$5) RETURNING id", [b.startsOn, b.name!.trim(), b.kind, b.url ?? null, b.notes?.slice(0, 500) ?? null])).rows[0];
      await audit(this.pool, a, "search_update.created", r.id, undefined, { startsOn: b.startsOn, name: b.name });
      return { id: r.id };
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An update with this date and name already exists."); throw e; }
  }
  @Patch(":id")
  async update(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string, @Body() b: { startsOn?: string; name?: string; kind?: string; url?: string | null; notes?: string | null }) {
    this.check(b, true);
    const r = (await this.pool.query("UPDATE search_updates SET starts_on = coalesce($2, starts_on), name = coalesce($3, name), kind = coalesce($4, kind), url = CASE WHEN $7 THEN $5 ELSE url END, notes = CASE WHEN $8 THEN $6 ELSE notes END WHERE id = $1 RETURNING id", [id, b.startsOn ?? null, b.name?.trim() ?? null, b.kind ?? null, b.url ?? null, b.notes?.slice(0, 500) ?? null, b.url !== undefined, b.notes !== undefined])).rows[0];
    if (!r) throw new NotFoundException();
    await audit(this.pool, a, "search_update.updated", id, undefined, b);
    return { id };
  }
  @Delete(":id") @HttpCode(200)
  async remove(@Adm() a: AdminCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = (await this.pool.query("DELETE FROM search_updates WHERE id = $1 RETURNING id", [id])).rows[0];
    if (!r) throw new NotFoundException();
    await audit(this.pool, a, "search_update.deleted", id);
    return { deleted: true };
  }
}
