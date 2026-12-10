import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Req, ServiceUnavailableException } from "@nestjs/common";
import { AI_BOTS, checkAiBots, crawl, guardedFetch, llmsTxtPresence, type GuardOptions, type PageRecord } from "@ddseo/crawler";
import { RULES, runAudit } from "@ddseo/audit-rules";
import { LICENCE_DAYS, generateLicenceKey, hashLicenceKey } from "@ddseo/shared";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { sendMail, turnstileVerify, type SendFn, type TurnstileFn } from "./mail.js";
import { RateLimiter, clientIp, enforce, hashIp } from "./ratelimit.js";
import { PG_POOL } from "./tenant.js";
import { getSetting } from "./admin.service.js";

export const PUBLIC_DEPS = Symbol("PUBLIC_DEPS");
export interface AnswerSample { prompt: string; mentioned: boolean; cited: boolean }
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
}

const DAY = 86_400_000;
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com", "gmx.com", "mail.com", "yandex.com"]);
const pepper = () => process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-licence-pepper";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function normalizeEmail(raw: string): { email: string; norm: string; domain: string } | null {
  const email = raw.trim().toLowerCase();
  const m = /^([^\s@+]+)(\+[^\s@]*)?@([a-z0-9.-]+\.[a-z]{2,})$/.exec(email);
  return m ? { email, norm: `${m[1]}@${m[3]}`, domain: m[3]! } : null;
}

function publicUrl(raw: unknown, guard?: GuardOptions): URL {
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
      const sev = { critical: 0, high: 0, medium: 0, low: 0 };
      for (const f of findings) sev[f.severity]++;
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      job.result = {
        host: u.hostname, pagesCrawled: pages.length, limit: 50, partial: s.stoppedEarly, findingsBySeverity: sev, totalFindings: findings.length,
        topFindings: [...findings].sort((a, b) => order[a.severity] - order[b.severity] || b.urls.length - a.urls.length).slice(0, 10).map((f) => ({ id: f.ruleId, title: f.title, severity: f.severity, affectedUrls: f.urls.length, recommendation: f.recommendation })),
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
      note: "Observed from your public pages. These are readiness signals, not a ranking or a visibility score.",
      cta: { text: "Request a free licence key", href: "/request-licence" },
    };
  }

  // -------- free licence request (verified email, Turnstile, one per email and company domain)
  @Post("licence-request")
  @HttpCode(201)
  async request(@Req() req: never, @Body() body: { email?: string; company?: string; site?: string; note?: string; locale?: string; turnstileToken?: string }) {
    const ip = clientIp(req);
    enforce(this.limiter, "licreq", ip, 5, DAY);
    if (!(await (this.deps.turnstile ?? turnstileVerify)(body?.turnstileToken, ip))) throw new BadRequestException("We could not verify you are human. Please try again.");
    const e = normalizeEmail(body?.email ?? "");
    if (!e) throw new BadRequestException("Enter a valid email address.");
    const company = FREE_MAIL.has(e.domain) ? null : e.domain;
    const issued = (await this.pool.query("SELECT 1 FROM licence_requests WHERE licence_id IS NOT NULL AND (email_norm = $1 OR ($2::text IS NOT NULL AND company_domain = $2))", [e.norm, company])).rows[0];
    if (issued) throw new ConflictException("A free licence has already been issued for this email or company. Contact us if you need another.");
    const token = randomBytes(24).toString("hex");
    await this.pool.query("INSERT INTO licence_requests (email, email_norm, company_domain, company, site, note, locale, token_hash, ip_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [e.email, e.norm, company, body?.company?.trim().slice(0, 120) || null, body?.site?.trim().slice(0, 200) || null, body?.note?.trim().slice(0, 500) || null, body?.locale === "ar" ? "ar" : "en", sha(token), hashIp(ip)]);
    const link = `${process.env.WEB_URL ?? "http://localhost:3010"}/${body?.locale === "ar" ? "ar" : "en"}/request-licence/verify?token=${token}`;
    const delivered = await sendMail(this.pool, { to: e.email, kind: "verify", subject: "Confirm your email for your free DDSEO licence", body: `Confirm your email to receive your free DDSEO licence key (valid 48 hours):\n\n${link}\n\nIf you did not ask for this, ignore this email.` }, this.deps.send);
    // Without a mail provider the link is returned in development only, so the flow can be tested end to end.
    return { status: "verification_sent", ...(delivered === "no_provider" && process.env.NODE_ENV !== "production" ? { devVerifyUrl: link } : {}) };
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
      await sendMail(this.pool, { to: r.email, kind: "licence", subject: "Your free DDSEO licence key", body: `Your licence key: ${key}\n\nSign in, open Licence and enter it. It gives you ${LICENCE_DAYS} days.`, dedupeKey: `licence:${lic.id}` }, this.deps.send);
      return { key, email: r.email, days: LICENCE_DAYS };
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }
}
