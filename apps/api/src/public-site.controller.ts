import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, OnModuleInit, Post, Req } from "@nestjs/common";
import { AI_BOTS, checkAiBots, guardedFetch, llmsTxtPresence } from "@ddseo/crawler";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { sendMail, turnstileVerify } from "./mail.js";
import { RateLimiter, clientIp, enforce, hashIp } from "./ratelimit.js";
import { PG_POOL } from "./tenant.js";
import { getSetting } from "./admin.service.js";
import { PUBLIC_DEPS, normalizeEmail, publicUrl, type PublicDeps } from "./public.controller.js";
import { analyseInstant } from "./instant-check.js";
import { checkHreflang, checkJsonLd, extractJsonLd, linksBack, readLlmsTxt, readMeta } from "./site-tools.js";

const DAY = 86_400_000, MIN = 60_000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const TOKEN_RE = /^[0-9a-f]{48}$/;
const webBase = () => process.env.WEB_URL ?? "http://localhost:3010";

export interface PsiResult { performanceScore: number | null; lcpMs: number | null; cls: number | null; tbtMs: number | null; fcpMs: number | null; fieldData: boolean }
/** PageSpeed Insights, mobile. Needs PAGESPEED_API_KEY; tests inject fixtures. Null = not available. */
export type PsiFn = (url: string) => Promise<PsiResult | null>;
export const psiFromEnv: PsiFn = async (url) => {
  const key = process.env.PAGESPEED_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=${encodeURIComponent(url)}&key=${key}`, { signal: AbortSignal.timeout(50_000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number | null } }; audits?: Record<string, { numericValue?: number }> }; loadingExperience?: { metrics?: object } };
    const a = j.lighthouseResult?.audits ?? {}, s = j.lighthouseResult?.categories?.performance?.score;
    return { performanceScore: typeof s === "number" ? Math.round(s * 100) : null, lcpMs: a["largest-contentful-paint"]?.numericValue ?? null, cls: a["cumulative-layout-shift"]?.numericValue ?? null, tbtMs: a["total-blocking-time"]?.numericValue ?? null, fcpMs: a["first-contentful-paint"]?.numericValue ?? null, fieldData: !!j.loadingExperience?.metrics };
  } catch { return null; }
};

/** Free mini-tools (no sign-up, rate limited, SSRF guarded, nothing stored), contact, newsletter, uptime. §2V. */
@Controller("api/public")
export class PublicSiteController implements OnModuleInit {
  private limiter: RateLimiter;
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(PUBLIC_DEPS) private readonly deps: PublicDeps) { this.limiter = deps.limiter ?? new RateLimiter(); }

  onModuleInit() {
    // Own-host uptime sample every 5 minutes in production only (the status page states how many samples it rests on).
    if (process.env.NODE_ENV === "production") setInterval(() => { void this.sample().catch(() => undefined); }, 5 * MIN).unref();
  }

  private async open() { if (!(await getSetting(this.pool, "free_tools_open").catch(() => true))) throw new BadRequestException("The free tools are paused right now. Please try again later."); }
  private fopts(ua: string) { return { guard: this.deps.guard, timeoutMs: 12_000, userAgent: ua }; }
  private async page(raw: unknown, bucket: string, req: never, max = 30) {
    await this.open();
    enforce(this.limiter, bucket, clientIp(req), max, DAY);
    const u = publicUrl(raw, this.deps.guard);
    const f = await guardedFetch(u.href, this.fopts("DDSEOBot-free-tool"));
    if (!f.ok || f.status === null || !f.body) throw new BadRequestException("We could not read that page. Check the address and that it is public.");
    return { u, status: f.status, html: f.body, headers: f.headers, finalUrl: f.finalUrl };
  }

  @Post("tools/robots")
  @HttpCode(200)
  async robots(@Req() req: never, @Body() body: { url?: string }) {
    await this.open();
    enforce(this.limiter, "tool-robots", clientIp(req), 30, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    const r = await guardedFetch(u.origin + "/robots.txt", this.fopts("DDSEOBot-free-tool"));
    const text = r.ok && r.status === 200 ? r.body : null;
    const eff = text ?? (r.ok && r.status === 404 ? "" : null);
    return { host: u.hostname, robotsStatus: r.ok ? r.status : null, read: text !== null, bots: eff === null ? AI_BOTS.map((bot) => ({ bot, status: "unknown" })) : checkAiBots(eff, u.origin, AI_BOTS), sitemaps: text ? [...text.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]!).slice(0, 5) : [], note: "Read from your public robots.txt. Access is evidence of what crawlers may fetch, not a ranking factor." };
  }

  @Post("tools/schema")
  @HttpCode(200)
  async schema(@Req() req: never, @Body() body: { url?: string; jsonld?: string }) {
    if (typeof body?.jsonld === "string" && body.jsonld.trim()) {
      await this.open(); enforce(this.limiter, "tool-schema", clientIp(req), 60, DAY);
      return { source: "pasted", ...checkJsonLd([body.jsonld.slice(0, 100_000)]), note: "Checks the common required and recommended properties. It does not guarantee a rich result." };
    }
    const p = await this.page(body?.url, "tool-schema", req, 60);
    return { source: "url", host: p.u.hostname, ...checkJsonLd(extractJsonLd(p.html).slice(0, 20)), note: "Checks the common required and recommended properties. It does not guarantee a rich result." };
  }

  @Post("tools/hreflang")
  @HttpCode(200)
  async hreflang(@Req() req: never, @Body() body: { url?: string }) {
    const p = await this.page(body?.url, "tool-hreflang", req, 20);
    const rep = checkHreflang(p.html, p.finalUrl);
    // Return links: fetch up to 4 alternates and see whether each lists this page back (hreflang needs both directions).
    const targets = rep.entries.filter((e) => /^https?:\/\//i.test(e.href) && e.href.replace(/\/$/, "") !== p.finalUrl.replace(/\/$/, "")).slice(0, 4);
    const back = await Promise.all(targets.map(async (e) => {
      try { const x = await guardedFetch(e.href, this.fopts("DDSEOBot-free-tool")); return { lang: e.lang, href: e.href, status: x.ok ? x.status : null, linksBack: x.ok && x.body ? linksBack(x.body, p.finalUrl) : null }; } catch { return { lang: e.lang, href: e.href, status: null, linksBack: null }; }
    }));
    return { host: p.u.hostname, page: p.finalUrl, ...rep, returnLinks: back, returnLinksChecked: targets.length, note: "Return links are checked for up to four alternate pages. Unknown means the alternate could not be read." };
  }

  @Post("tools/meta")
  @HttpCode(200)
  async meta(@Req() req: never, @Body() body: { url?: string }) {
    const p = await this.page(body?.url, "tool-meta", req, 60);
    return { host: p.u.hostname, page: p.finalUrl, meta: readMeta(p.html), note: "Read from the page as served. Search engines and AI assistants may show something different." };
  }

  @Post("tools/llms-txt")
  @HttpCode(200)
  async llms(@Req() req: never, @Body() body: { url?: string }) {
    await this.open();
    enforce(this.limiter, "tool-llms", clientIp(req), 30, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    const r = await guardedFetch(u.origin + "/llms.txt", this.fopts("DDSEOBot-free-tool"));
    const presence = llmsTxtPresence(r.ok ? r.status : null);
    return { host: u.hostname, presence, report: presence === "present" && r.body ? readLlmsTxt(r.body) : null, preview: presence === "present" && r.body ? r.body.slice(0, 4000) : null, note: "llms.txt is a proposal for describing a site to AI tools. No search engine or AI vendor has confirmed that it affects visibility, and we do not claim it does." };
  }

  @Post("tools/speed")
  @HttpCode(200)
  async speed(@Req() req: never, @Body() body: { url?: string }) {
    await this.open();
    enforce(this.limiter, "tool-speed", clientIp(req), 10, DAY);
    const u = publicUrl(body?.url, this.deps.guard);
    const psi = await (this.deps.psi ?? psiFromEnv)(u.href).catch(() => null);
    if (psi) return { host: u.hostname, method: "pagespeed-insights", infoClass: "observed", psi, note: "Lab data from Google PageSpeed Insights (mobile). The score is Google's, not ours." };
    // No key or PSI failed: the same one-fetch estimate as the home page check, clearly labelled.
    const t0 = Date.now(), f = await guardedFetch(u.href, this.fopts("DDSEOBot-free-tool"));
    if (!f.ok || f.status === null || !f.body) throw new BadRequestException("We could not read that page. Check the address and that it is public.");
    const est = analyseInstant({ status: f.status, headers: f.headers, html: f.body, ms: Date.now() - t0, robotsStatus: null, robotsTxt: null }).find((c) => c.id === "mobile_speed")!;
    return { host: u.hostname, method: "estimate", infoClass: "estimated", psi: null, estimate: est.facts, note: "PageSpeed Insights is not connected yet, so this is an estimate from one fetch (response time, page weight, viewport tag), not a lab score." };
  }

  // ---- contact (to the owner mailbox)
  @Post("contact")
  @HttpCode(201)
  async contact(@Req() req: never, @Body() body: { name?: string; email?: string; message?: string; locale?: string; turnstileToken?: string }) {
    const ip = clientIp(req);
    enforce(this.limiter, "contact", ip, 5, DAY);
    if (!(await (this.deps.turnstile ?? turnstileVerify)(body?.turnstileToken, ip))) throw new BadRequestException("We could not verify you are human. Please try again.");
    const e = normalizeEmail(body?.email ?? ""), name = body?.name?.trim().slice(0, 120) ?? "", message = body?.message?.trim().slice(0, 4000) ?? "";
    if (!e) throw new BadRequestException("Enter a valid email address.");
    if (!name) throw new BadRequestException("Enter your name.");
    if (message.length < 10) throw new BadRequestException("Write a short message (at least 10 characters).");
    const locale = body?.locale === "ar" ? "ar" : "en";
    const id = (await this.pool.query("INSERT INTO contact_messages (name, email, message, locale, ip_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id", [name, e.email, message, locale, hashIp(ip)])).rows[0].id as string;
    const to = process.env.CONTACT_TO ?? "admin@ddotsseo.com";
    await sendMail(this.pool, { to, kind: "contact", subject: `DDSEO contact: ${name}`, body: `From: ${name} <${e.email}> (${locale})\n\n${message}`, dedupeKey: `contact:${id}` }, this.deps.send);
    return { status: "received" };
  }

  // ---- newsletter (double opt-in)
  @Post("newsletter")
  @HttpCode(200)
  async subscribe(@Req() req: never, @Body() body: { email?: string; locale?: string; turnstileToken?: string }) {
    const ip = clientIp(req);
    enforce(this.limiter, "newsletter", ip, 6, DAY);
    if (!(await (this.deps.turnstile ?? turnstileVerify)(body?.turnstileToken, ip))) throw new BadRequestException("We could not verify you are human. Please try again.");
    const e = normalizeEmail(body?.email ?? "");
    if (!e) throw new BadRequestException("Enter a valid email address.");
    const locale = body?.locale === "ar" ? "ar" : "en";
    const token = randomBytes(24).toString("hex");
    // Same answer whether or not the address is already subscribed (no way to probe who subscribed).
    const row = (await this.pool.query("INSERT INTO newsletter_subscribers (email, email_norm, locale, token_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (email_norm) DO UPDATE SET token_hash = EXCLUDED.token_hash WHERE newsletter_subscribers.confirmed_at IS NULL OR newsletter_subscribers.unsubscribed_at IS NOT NULL RETURNING id", [e.email, e.norm, locale, sha(token)])).rows[0];
    if (row) {
      const link = `${webBase()}${locale === "ar" ? "/ar" : ""}/newsletter/confirm?token=${token}`;
      const delivered = await sendMail(this.pool, { to: e.email, kind: "newsletter", subject: locale === "ar" ? "أكّد اشتراكك في نشرة DDSEO" : "Confirm your DDSEO newsletter subscription", body: locale === "ar" ? `أكّد اشتراكك بالضغط على الرابط:\n\n${link}\n\nإن لم تطلب ذلك تجاهل الرسالة.` : `Confirm your subscription:\n\n${link}\n\nIf you did not ask for this, ignore this email.`, dedupeKey: `newsletter:${sha(token)}` }, this.deps.send);
      return { status: "confirmation_sent", ...(delivered === "no_provider" && process.env.NODE_ENV !== "production" ? { devConfirmUrl: link } : {}) };
    }
    return { status: "confirmation_sent" };
  }

  @Post("newsletter/confirm")
  @HttpCode(200)
  async confirm(@Req() req: never, @Body() body: { token?: string }) {
    enforce(this.limiter, "nlconfirm", clientIp(req), 30, DAY);
    if (!TOKEN_RE.test(body?.token ?? "")) throw new NotFoundException();
    const r = await this.pool.query("UPDATE newsletter_subscribers SET confirmed_at = COALESCE(confirmed_at, now()), unsubscribed_at = NULL WHERE token_hash = $1 RETURNING id", [sha(body.token!)]);
    if (!r.rows[0]) throw new NotFoundException();
    return { status: "subscribed" };
  }

  @Post("newsletter/unsubscribe")
  @HttpCode(200)
  async unsubscribe(@Req() req: never, @Body() body: { token?: string }) {
    enforce(this.limiter, "nlunsub", clientIp(req), 30, DAY);
    if (!TOKEN_RE.test(body?.token ?? "")) throw new NotFoundException();
    const r = await this.pool.query("UPDATE newsletter_subscribers SET unsubscribed_at = now() WHERE token_hash = $1 RETURNING id", [sha(body.token!)]);
    if (!r.rows[0]) throw new NotFoundException();
    return { status: "unsubscribed" };
  }

  // ---- status page: own-host uptime from stored samples
  private async sample() {
    const last = (await this.pool.query("SELECT checked_at FROM status_checks ORDER BY checked_at DESC LIMIT 1")).rows[0];
    if (last && Date.now() - new Date(last.checked_at).getTime() < 4 * MIN) return;
    const t0 = Date.now();
    const db = await this.pool.query("SELECT 1").then(() => true, () => false);
    const web = this.deps.webCheck ? await this.deps.webCheck().catch(() => false) : await fetch(`${process.env.STATUS_WEB_URL ?? webBase()}/`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false);
    await this.pool.query("INSERT INTO status_checks (api_ok, db_ok, web_ok, ms) VALUES (true,$1,$2,$3)", [db, web, Date.now() - t0]);
    await this.pool.query("DELETE FROM status_checks WHERE checked_at < now() - interval '90 days'");
  }

  @Get("status")
  async status(@Req() req: never) {
    enforce(this.limiter, "status", clientIp(req), 300, DAY);
    await this.sample().catch(() => undefined);
    const cur = (await this.pool.query("SELECT checked_at, api_ok, db_ok, web_ok, ms FROM status_checks ORDER BY checked_at DESC LIMIT 1")).rows[0];
    const days = (await this.pool.query("SELECT to_char(date_trunc('day', checked_at), 'YYYY-MM-DD') AS day, count(*)::int AS checks, count(*) FILTER (WHERE api_ok AND db_ok AND COALESCE(web_ok, true))::int AS ok FROM status_checks WHERE checked_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1")).rows as { day: string; checks: number; ok: number }[];
    const checks = days.reduce((a, d) => a + d.checks, 0), ok = days.reduce((a, d) => a + d.ok, 0);
    return {
      api: cur ? cur.api_ok && cur.db_ok : null, web: cur ? cur.web_ok : null, checkedAt: cur?.checked_at ?? null, responseMs: cur?.ms ?? null,
      uptime30d: checks >= 20 ? Math.round((ok / checks) * 10000) / 100 : null, samples30d: checks, days,
      note: "Our own check of ddotsseo.com and the API, sampled about every 5 minutes. The percentage appears once there are at least 20 samples.",
    };
  }
}
