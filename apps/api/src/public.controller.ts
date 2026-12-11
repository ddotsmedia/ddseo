import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Req, ServiceUnavailableException } from "@nestjs/common";
import { AI_BOTS, checkAiBots, crawl, guardedFetch, llmsTxtPresence, type GuardOptions, type PageRecord } from "@ddseo/crawler";
import { RULES, runAudit } from "@ddseo/audit-rules";
import { auditFromFindings, type AuditSeverity, assistantCards, FREE_LIMITS, GROWTH_LIMITS, LICENCE_DAYS, VERIFIED_FREE_CRAWL_PAGES, generateLicenceKey, hashLicenceKey } from "@ddseo/shared";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { sendMail, turnstileVerify, type SendFn, type TurnstileFn } from "./mail.js";
import { RateLimiter, clientIp, enforce, hashIp } from "./ratelimit.js";
import { PG_POOL } from "./tenant.js";
import { getSetting, notifyOwner } from "./admin.service.js";
import { analyseInstant } from "./instant-check.js";

export const PUBLIC_DEPS = Symbol("PUBLIC_DEPS");
export interface AnswerSample { prompt: string; mentioned: boolean; cited: boolean; assistant?: string; recommended?: boolean }
export interface PublicDeps {
  guard?: GuardOptions; perHostIntervalMs?: number; limiter?: RateLimiter;
  send?: SendFn; turnstile?: TurnstileFn;
  /** fetch used for entity checks (Wikidata / Knowledge Graph). Tests inject recorded fixtures. */
  entityFetch?: typeof fetch;
  /** Live AI answer sampling (needs a provider key). Absent or null = "not run". */
  sampleAnswers?: (brand: string, domain: string) => Promise<AnswerSample[] | null>;
  /** Onboarding / site verification (tests inject fakes; defaults use the SSRF-guarded fetch and the system resolver). */
  fetchHtml?: (url: string) => Promise<{ status: number | null; body: string | null }>;
  resolveTxt?: (host: string) => Promise<string[][]>;
  /** Competitor suggestions from SERP overlap. Needs a SERP provider key; absent = no suggestions (the user types them). */
  serpCompetitors?: (domain: string, country: string, lang: string) => Promise<string[] | null>;
  /** Free speed tool: PageSpeed Insights (needs PAGESPEED_API_KEY). Absent = built-in env lookup, null = estimate. */
  psi?: (url: string) => Promise<import("./public-site.controller.js").PsiResult | null>;
  /** Status page: check of the public web host. Tests inject it. */
  webCheck?: () => Promise<boolean>;
}

const DAY = 86_400_000;
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com", "gmx.com", "mail.com", "yandex.com"]);
const pepper = () => process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-licence-pepper";
const PHONE_RE = /^\+?[0-9 ()-]{6,30}$/, TOKEN_RE = /^[0-9a-f]{48}$/;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function normalizeEmail(raw: string): { email: string; norm: string; domain: string } | null {
  const email = raw.trim().toLowerCase();
  const m = /^([^\s@+]+)(\+[^\s@]*)?@([a-z0-9.-]+\.[a-z]{2,})$/.exec(email);
  return m ? { email, norm: `${m[1]}@${m[3]}`, domain: m[3]! } : null;
}

export function publicUrl(raw: unknown, guard?: GuardOptions): URL {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(String(raw)) ? String(raw) : `https://${String(raw)}`); } catch { throw new BadRequestException("Enter a website address, for example example.com"); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") && !guard?.allowLoopbackForTesting) throw new BadRequestException("Enter a website address, for example example.com");
  return u;
}

interface Job { status: "running" | "done" | "failed"; result?: unknown; error?: string; createdAt: number }

/** Public tools: no login. Per-IP limits, SSRF-guarded fetching, nothing about the visitor's site is stored. */
@Controller("api/public")
export class PublicController {
  private jobs = new Map<string, Job>();
  private running = 0;
  private limiter: RateLimiter;
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(PUBLIC_DEPS) private readonly deps: PublicDeps) { this.limiter = deps.limiter ?? new RateLimiter(); }

  /** Admin switch: free tools can be closed (e.g. during abuse). */
  private async freeToolsOpen() { if (!(await getSetting(this.pool, "free_tools_open").catch(() => true))) throw new ServiceUnavailableException("The free tools are paused right now. Please try again later."); }

  // -------- free 50-page audit (async job)
  @Post("audit")
  @HttpCode(202)
  async startAudit(@Req() req: never, @Body() body: { url?: string }) {
    await this.freeToolsOpen();
    enforce(this.limiter, "audit", clientIp(req), 3, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    if (this.running >= 2) throw new ServiceUnavailableException("The free audit is busy. Please try again in a minute.");
    for (const [k, j] of this.jobs) if (Date.now() - j.createdAt > 3_600_000) this.jobs.delete(k);
    const id = randomBytes(16).toString("hex");
    const job: Job = { status: "running", createdAt: Date.now() };
    this.jobs.set(id, job);
    this.running++;
    void this.runAudit(u, job).finally(() => this.running--);
    return { id, status: "running" };
  }

  @Get("audit/:id")
  audit(@Param("id") id: string) {
    const j = this.jobs.get(id);
    if (!j) throw new NotFoundException("This audit has expired. Run a new one.");
    return { status: j.status, ...(j.status === "done" ? { result: j.result } : {}), ...(j.status === "failed" ? { error: j.error } : {}) };
  }

  private async runAudit(u: URL, job: Job) {
    try {
      const pages: PageRecord[] = [];
      const started = Date.now();
      const s = await crawl({ startUrl: u.origin + "/", maxPages: 50, maxDepth: 3, concurrency: 2, perHostIntervalMs: this.deps.perHostIntervalMs ?? 500, guard: this.deps.guard, userAgent: "DDSEOBot-free-audit", shouldStop: () => Date.now() - started > 150_000, onPage: (p) => { pages.push(p); } });
      if (pages.length === 0 || pages.every((p) => p.fetchStatus !== "ok")) { job.status = "failed"; job.error = "We could not reach that website. Check the address and that it is public."; return; }
      const findings = runAudit(pages, s.sitemapUrls, RULES, s.robotsStatus, s.robotsBlocked);
      const auditRows = findings.map((f) => ({ rule_id: f.ruleId, severity: f.severity as AuditSeverity, affected_count: f.urls.length }));
      const sev = { critical: 0, high: 0, medium: 0, low: 0 };
      for (const f of findings) sev[f.severity]++;
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      job.result = {
        host: u.hostname, pagesCrawled: pages.length, limit: 50, partial: s.stoppedEarly, findingsBySeverity: sev, totalFindings: findings.length,
        topFindings: [...findings].sort((a, b) => order[a.severity] - order[b.severity] || b.urls.length - a.urls.length).slice(0, 10).map((f) => ({ id: f.ruleId, title: f.title, severity: f.severity, affectedUrls: f.urls.length, recommendation: f.recommendation })),
        audit: { en: auditFromFindings(auditRows, { crawl: true, speed: null }, "en"), ar: auditFromFindings(auditRows, { crawl: true, speed: null }, "ar") },
        aiBots: checkAiBots(s.robotsTxt, u.origin), llmsTxt: llmsTxtPresence(s.llmsTxtStatus), sitemapUrls: s.sitemapUrls.length,
        cta: { text: "Request a free licence key", href: "/request-licence" },
      };
      job.status = "done";
    } catch { job.status = "failed"; job.error = "The audit could not be completed. Please try again later."; }
  }

  // -------- free AI visibility check (sync, light)
  @Post("ai-check")
  @HttpCode(200)
  async aiCheck(@Req() req: never, @Body() body: { url?: string; brand?: string }) {
    await this.freeToolsOpen();
    enforce(this.limiter, "aicheck", clientIp(req), 10, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    const brand = body?.brand?.trim().slice(0, 80) || "";
    const f = { guard: this.deps.guard, timeoutMs: 10_000, userAgent: "DDSEOBot-free-check" };
    const [home, robots, llms] = await Promise.all([guardedFetch(u.origin + "/", f), guardedFetch(u.origin + "/robots.txt", f), guardedFetch(u.origin + "/llms.txt", f)]);
    if (!home.ok || home.status !== 200 || !home.body) throw new BadRequestException("We could not read that website's home page. Check the address and that it is public.");
    const robotsTxt = robots.ok && robots.status === 200 ? robots.body : null;
    const types = new Set<string>();
    for (const m of home.body.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try { const walk = (x: unknown): void => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { const o = x as Record<string, unknown>; for (const t of [o["@type"]].flat()) if (typeof t === "string") types.add(t); walk(o["@graph"]); } }; walk(JSON.parse(m[1]!)); } catch { /* invalid JSON-LD is simply not counted */ }
    }
    let sampling: { status: "ok" | "not_run"; reason?: string; samples?: AnswerSample[] } = { status: "not_run", reason: "needs_provider" };
    if (this.deps.sampleAnswers && brand) { const s = await this.deps.sampleAnswers(brand, u.hostname.replace(/^www\./, "")).catch(() => null); if (s) sampling = { status: "ok", samples: s }; }
    const bots = checkAiBots(robotsTxt, u.origin, AI_BOTS);
    return {
      host: u.hostname,
      aiBots: bots, robots: robotsTxt === null ? "unknown" : "read",
      llmsTxt: llmsTxtPresence(llms.ok ? llms.status : null),
      structuredData: { types: [...types], organisation: [...types].some((t) => /^(Organization|LocalBusiness|Corporation)$/.test(t)) },
      sitemapDeclared: robotsTxt ? /^sitemap:/im.test(robotsTxt) : null,
      answerSampling: sampling,
      assistants: assistantCards(sampling.status === "ok" ? sampling.samples : null),   // one card per assistant; "not_tested" unless that assistant really answered
      note: "Observed from your public pages. These are readiness signals, not a ranking or a visibility score.",
      cta: { text: "Request a free licence key", href: "/request-licence" },
    };
  }

  /** The plan numbers shown on the public pricing card; one source of truth (shared/plan.ts), so the site never drifts from what the server enforces. */
  @Get("plans")
  plans() { return { free: { ...FREE_LIMITS, verifiedCrawlPages: VERIFIED_FREE_CRAWL_PAGES }, growth: { ...GROWTH_LIMITS, days: LICENCE_DAYS } }; }

  // -------- instant check on the home page: one field, five plain results, no sign-up, nothing stored
  @Post("instant-check")
  @HttpCode(200)
  async instantCheck(@Req() req: never, @Body() body: { url?: string }) {
    await this.freeToolsOpen();
    enforce(this.limiter, "instant", clientIp(req), 12, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    const f = { guard: this.deps.guard, timeoutMs: 12_000, userAgent: "DDSEOBot-instant-check" };
    const t0 = Date.now();
    const [home, robots] = await Promise.all([guardedFetch(u.origin + "/", f).then((r) => ({ r, ms: Date.now() - t0 })), guardedFetch(u.origin + "/robots.txt", f)]);
    if (!home.r.ok || home.r.status === null || !home.r.body) throw new BadRequestException("We could not read that website's home page. Check the address and that it is public.");
    const checks = analyseInstant({ status: home.r.status, headers: home.r.headers, html: home.r.body, ms: home.ms, robotsStatus: robots.ok ? robots.status : null, robotsTxt: robots.ok && robots.status === 200 ? robots.body : null });
    return { host: u.hostname, checks, note: "Read from your public home page. These are readiness signals, not a ranking.", cta: { text: "Start free", href: "/sign-up" } };
  }

  // -------- free licence request (verified email, Turnstile, one per email and company domain)
  @Post("licence-request")
  @HttpCode(201)
  async request(@Req() req: never, @Body() body: { email?: string; company?: string; site?: string; note?: string; phone?: string; locale?: string; turnstileToken?: string }) {
    const ip = clientIp(req);
    enforce(this.limiter, "licreq", ip, 5, DAY);
    if (!(await (this.deps.turnstile ?? turnstileVerify)(body?.turnstileToken, ip))) throw new BadRequestException("We could not verify you are human. Please try again.");
    const e = normalizeEmail(body?.email ?? "");
    if (!e) throw new BadRequestException("Enter a valid email address.");
    const company = FREE_MAIL.has(e.domain) ? null : e.domain;
    const issued = (await this.pool.query("SELECT 1 FROM licence_requests WHERE licence_id IS NOT NULL AND (email_norm = $1 OR ($2::text IS NOT NULL AND company_domain = $2))", [e.norm, company])).rows[0];
    if (issued) throw new ConflictException("A free licence has already been issued for this email or company. Contact us if you need another.");
    const token = randomBytes(24).toString("hex"), statusToken = randomBytes(24).toString("hex");
    const phone = body?.phone?.trim().slice(0, 30) || null;
    if (phone && !PHONE_RE.test(phone)) throw new BadRequestException("Enter a phone number with digits only, or leave it empty.");
    await this.pool.query("INSERT INTO licence_requests (email, email_norm, company_domain, company, site, note, phone, locale, token_hash, status_token_hash, ip_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [e.email, e.norm, company, body?.company?.trim().slice(0, 120) || null, body?.site?.trim().slice(0, 200) || null, body?.note?.trim().slice(0, 500) || null, phone, body?.locale === "ar" ? "ar" : "en", sha(token), sha(statusToken), hashIp(ip)]);
    await notifyOwner(this.pool, { subject: "New licence request", body: `A new licence request arrived from ${e.email}. Open the admin Today page to review it.`, dedupeKey: `licreq:${sha(token)}` }, { send: this.deps.send });
    const web = `${process.env.WEB_URL ?? "http://localhost:3010"}${body?.locale === "ar" ? "/ar" : ""}/request-licence`;
    const link = `${web}/verify?token=${token}`, statusLink = `${web}/status?token=${statusToken}`;
    const delivered = await sendMail(this.pool, { to: e.email, kind: "verify", subject: "Confirm your email for your free DDSEO licence", body: `Confirm your email to receive your free DDSEO licence key (valid 48 hours):\n\n${link}\n\nFollow your request here:\n${statusLink}\n\nIf you did not ask for this, ignore this email.` }, this.deps.send);
    // Without a mail provider the link is returned in development only, so the flow can be tested end to end.
    return { status: "verification_sent", statusToken, ...(delivered === "no_provider" && process.env.NODE_ENV !== "production" ? { devVerifyUrl: link } : {}) };
  }

  /** Step 2 (optional): company, phone, what for. The status token is the capability; it cannot verify the email or release a key. */
  @Post("licence-request/details")
  @HttpCode(200)
  async details(@Req() req: never, @Body() body: { statusToken?: string; company?: string; phone?: string; note?: string }) {
    enforce(this.limiter, "licdetails", clientIp(req), 20, DAY);
    if (!body?.statusToken || !TOKEN_RE.test(body.statusToken)) throw new BadRequestException("This link is invalid or has expired.");
    const phone = body.phone?.trim().slice(0, 30) || null;
    if (phone && !PHONE_RE.test(phone)) throw new BadRequestException("Enter a phone number with digits only, or leave it empty.");
    const r = await this.pool.query("UPDATE licence_requests SET company = coalesce($2, company), phone = coalesce($3, phone), note = coalesce($4, note), details_at = now() WHERE status_token_hash = $1 AND licence_id IS NULL RETURNING id", [sha(body.statusToken), body.company?.trim().slice(0, 120) || null, phone, body.note?.trim().slice(0, 500) || null]);
    if (!r.rows[0]) throw new NotFoundException("This request was not found or is already approved.");
    return { saved: true };
  }

  /** Public status page data: pending / approved, never the key and never the email address. */
  @Get("licence-request/status/:token")
  async status(@Req() req: never, @Param("token") token: string) {
    enforce(this.limiter, "licstatus", clientIp(req), 120, DAY);
    if (!TOKEN_RE.test(token)) throw new NotFoundException("This link is invalid or has expired.");
    const r = (await this.pool.query("SELECT created_at, verified_at, licence_id, decided_at, reject_reason FROM licence_requests WHERE status_token_hash = $1", [sha(token)])).rows[0];
    if (!r) throw new NotFoundException("This link is invalid or has expired.");
    const state = r.licence_id ? "approved" : r.decided_at ? "rejected" : r.verified_at ? "pending" : "unverified";
    return { state, requestedAt: r.created_at, ...(state === "rejected" ? { reason: r.reject_reason } : {}) };
  }

  /** The emailed token proves email ownership; the key is shown once here and emailed. */
  @Post("licence-request/verify")
  @HttpCode(200)
  async verify(@Req() req: never, @Body() body: { token?: string }) {
    enforce(this.limiter, "licverify", clientIp(req), 20, DAY);
    const bad = new BadRequestException("This link is invalid or has expired. Request a new one.");
    if (!body?.token || !/^[0-9a-f]{48}$/.test(body.token)) throw bad;
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const r = (await c.query("SELECT * FROM licence_requests WHERE token_hash = $1 FOR UPDATE", [sha(body.token)])).rows[0];
      if (!r || r.licence_id || new Date(r.expires_at) < new Date()) { await c.query("ROLLBACK"); throw bad; }
      const dup = (await c.query("SELECT 1 FROM licence_requests WHERE licence_id IS NOT NULL AND (email_norm = $1 OR ($2::text IS NOT NULL AND company_domain = $2))", [r.email_norm, r.company_domain])).rows[0];
      if (dup) { await c.query("ROLLBACK"); throw new ConflictException("A free licence has already been issued for this email or company."); }
      // Admin switch: with manual approval on, a verified email waits in the admin queue instead of receiving a key at once.
      if ((await getSetting(c as unknown as pg.Pool, "licence_requests_manual").catch(() => false)) === true && !r.decided_at) {
        await c.query("UPDATE licence_requests SET verified_at = coalesce(verified_at, now()) WHERE id = $1", [r.id]);
        await c.query("COMMIT");
        return { status: "pending_approval", email: r.email };
      }
      if (r.decided_at) { await c.query("ROLLBACK"); throw new ConflictException("This request was already decided."); }
      const key = generateLicenceKey();
      const lic = (await c.query("INSERT INTO licences (key_hash, key_hint, batch, bound_email, duration_days) VALUES ($1,$2,'public-signup',$3,$4) RETURNING id", [hashLicenceKey(key, pepper()), key.slice(-4), r.email, LICENCE_DAYS])).rows[0];
      await c.query("UPDATE licence_requests SET verified_at = now(), licence_id = $2 WHERE id = $1", [r.id, lic.id]);
      await c.query("COMMIT");
      await sendMail(this.pool, { to: r.email, kind: "licence", subject: "Your free DDSEO licence key", body: `Your licence key: ${key}\n\nSign in, open Settings, then Plan, and enter it. It gives you ${LICENCE_DAYS} days.`, dedupeKey: `licence:${lic.id}` }, this.deps.send);
      return { key, email: r.email, days: LICENCE_DAYS };
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }
}
