import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { guardedFetch } from "@ddseo/crawler";
import { withTenant, createOrganisation, type Db } from "@ddseo/db";
import { AED_PER_USD, WIZARD_KEYWORDS, WIZARD_PROMPTS, checklistProgress, detectMarket, normaliseSite, pageHasVerifyTag, suggestPromptsAndKeywords, txtHasVerify, verifyMetaTag, verifyTxtValue, type Lang, VERIFIED_FREE_CRAWL_PAGES } from "@ddseo/shared";
import type pg from "pg";
import { AI_QUEUE, type AiQueue } from "./queue.js";
import { CRAWL_QUEUE, type CrawlQueue } from "./queue.js";
import { ProjectsController } from "./controllers.js";
import { GeoController } from "./geo.controller.js";
import { WorkController } from "./work.controller.js";
import { PUBLIC_DEPS, type PublicDeps } from "./public.controller.js";
import { orgUsage, planOf, rateUsage } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const lang = (v: unknown): Lang => (v === "ar" ? "ar" : "en");
const bare = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Best-effort brand name from a homepage: og:site_name, else the first part of the title, else the host. */
export function brandFromHtml(html: string | null, host: string): string {
  const og = html?.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,80})["']/i)?.[1];
  if (og) return og.trim();
  const title = html?.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim();
  if (title) { const part = title.split(/\s[-|–—:·]\s/).map((x) => x.trim()).filter(Boolean); const last = part.length > 1 ? part[part.length - 1]! : part[0]!; if (last.length <= 40) return last; }
  const label = host.split(".")[0] ?? host;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Free tier, plan and usage, site verification, 3-question onboarding, tool cards and the onboarding checklist (plan 3A). */
@Controller("api")
export class PlanController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(CRAWL_QUEUE) private readonly queue: CrawlQueue,
    @Inject(AI_QUEUE) private readonly aiQueue: AiQueue,
    @Optional() @Inject(PUBLIC_DEPS) private readonly deps: PublicDeps = {},
  ) {}

  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private async html(url: string) {
    if (this.deps.fetchHtml) return this.deps.fetchHtml(url);
    const r = await guardedFetch(url, { guard: this.deps.guard, userAgent: process.env.CRAWL_USER_AGENT, maxBytes: 1_000_000, timeoutMs: 10_000 });
    return { status: r.status, body: r.body };
  }

  // ---- accounts without a workspace get a free one (sign-up page and the app shell call this; idempotent)
  @Post("account/workspace")
  @UseGuards(AuthGuard)
  @HttpCode(200)
  async ensureWorkspace(@UserId() userId: string) {
    const c = await this.pool.connect();
    try {
      await c.query("SELECT pg_advisory_lock(hashtext($1))", [`ws:${userId}`]);   // sign-up page and shell may call at the same time: one workspace only
      const have = (await this.pool.query("SELECT org_id FROM admin_member_index WHERE user_id = $1 ORDER BY org_id LIMIT 1", [userId])).rows[0];
      if (have) return { orgId: have.org_id as string, created: false };
      const email = ((await this.pool.query("SELECT email FROM users WHERE id = $1", [userId])).rows[0]?.email as string | undefined) ?? "my";
      const name = `${email.split("@")[0]!.slice(0, 60)} workspace`;
      const id = await createOrganisation(name, {}, this.pool);
      await withTenant(id, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'owner')", [id, userId]), this.pool);
      return { orgId: id, created: true };
    } finally { await c.query("SELECT pg_advisory_unlock(hashtext($1))", [`ws:${userId}`]).catch(() => {}); c.release(); }
  }

  // ---- plan, limits and what is left
  @Get("plan")
  @UseGuards(AuthGuard, TenantGuard)
  async plan(@Tenant() t: TenantCtx, @UserId() userId: string) {
    const p = await planOf(this.pool, t.orgId);
    const used = { ...(await orgUsage(this.pool, t.orgId)), ...(await rateUsage(this.pool, t.orgId)) };
    const lim = p.limits as Record<string, number> | null, u = used as Record<string, number>;
    // Provider spend (plan 2T usage meter): this month's ledger in AED, rounded to 0.1, shown beside pages, keywords and prompts.
    u.providerSpendAedPerMonth = Math.round(Number(await this.tx(t, async (db) => (await db.query("SELECT coalesce(sum(cost_usd),0) AS n FROM usage_ledger WHERE created_at >= date_trunc('month', now())")).rows[0].n)) * AED_PER_USD * 10) / 10;
    const meters = lim ? Object.keys(lim).map((k) => ({ kind: k, used: u[k] ?? 0, limit: lim[k]!, remaining: Math.max(0, Math.round((lim[k]! - (u[k] ?? 0)) * 10) / 10) })) : [];
    return { tier: p.tier, verified: p.verified, licence: p.licenceState, meters, unlimited: !p.limits, verifiedCrawlPages: VERIFIED_FREE_CRAWL_PAGES, upgrade: p.tier === "free" || p.trial?.state === "active", ownerWorkspace: p.owner === true, trial: p.trial ? { state: p.trial.state, endsAt: p.trial.endsAt, daysLeft: p.trial.daysLeft, day: p.trial.day, cta: p.trial.cta } : null, emailVerified: !!(await this.pool.query(`SELECT 1 FROM users WHERE id = $1 AND "emailVerified"`, [userId])).rows[0] };
  }

  // ---- optional "verify your site": GSC connected, DNS TXT or meta tag unlocks a larger free crawl
  @Get("projects/:projectId/verification")
  @UseGuards(AuthGuard, TenantGuard)
  async verification(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT id, domain, verify_token, verified_at, verified_method FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      let token = p.verify_token as string | null;
      if (!token) { token = randomBytes(12).toString("base64url"); await db.query("UPDATE projects SET verify_token = $2 WHERE id = $1 AND verify_token IS NULL", [projectId, token]); token = (await db.query("SELECT verify_token FROM projects WHERE id = $1", [projectId])).rows[0].verify_token; }
      return { verified: !!p.verified_at, method: p.verified_method ?? null, verifiedAt: p.verified_at ?? null, domain: p.domain, metaTag: verifyMetaTag(token!), txtValue: verifyTxtValue(token!), unlocks: VERIFIED_FREE_CRAWL_PAGES };
    });
  }

  @Post("projects/:projectId/verification/check")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles("owner", "admin")
  @HttpCode(200)
  async verify(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { method?: string }) {
    const method = body?.method;
    if (method !== "meta" && method !== "dns" && method !== "gsc") throw new BadRequestException("method must be meta, dns or gsc");
    const p = await this.tx(t, async (db) => (await db.query("SELECT id, root_url, domain, verify_token FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]);
    if (!p) throw new NotFoundException("project not found");
    if (!p.verify_token) throw new BadRequestException("open the verification options first");
    let ok = false, reason = "not_found";
    if (method === "meta") {
      try { const r = await this.html(p.root_url); ok = !!r.body && pageHasVerifyTag(r.body, p.verify_token); if (!ok) reason = r.body ? "tag_missing" : "site_unreachable"; } catch { reason = "site_unreachable"; }
    } else if (method === "dns") {
      try { ok = txtHasVerify(await (this.deps.resolveTxt ?? resolveTxt)(p.domain), p.verify_token); } catch { ok = false; }
      if (!ok) reason = "txt_missing";
    } else {
      ok = !!(await this.tx(t, async (db) => (await db.query(
        `SELECT 1 FROM connectors c JOIN properties pr ON pr.connector_id = c.id WHERE c.project_id = $1 AND c.provider = 'google' AND c.status = 'connected' AND pr.kind = 'gsc' AND pr.project_id = $1 AND (pr.external_id ILIKE '%' || $2 || '%') LIMIT 1`, [projectId, p.domain])).rows[0]));
      if (!ok) reason = "gsc_not_connected";
    }
    if (!ok) return { verified: false, reason };
    await this.tx(t, (db) => db.query("UPDATE projects SET verified_at = now(), verified_method = $2 WHERE id = $1", [projectId, method]));
    return { verified: true, method, unlocks: VERIFIED_FREE_CRAWL_PAGES };
  }

  // ---- onboarding: 1) website -> brand/country/language (+ competitor suggestions when a SERP key exists)
  @Post("onboarding/detect")
  @UseGuards(AuthGuard, TenantGuard)
  @HttpCode(200)
  async detect(@Body() body: { site?: string; locale?: string }) {
    const site = normaliseSite(String(body?.site ?? ""));
    if (!site) throw new BadRequestException("Enter your website address, for example example.com");
    const market = detectMarket(site.host, lang(body?.locale));
    let page: string | null = null;
    try { page = (await this.html(site.rootUrl)).body; } catch { page = null; }
    const htmlLang = page?.match(/<html[^>]+lang=["']([a-z]{2})/i)?.[1]?.toLowerCase();
    const l: Lang = htmlLang === "ar" ? "ar" : htmlLang === "en" ? "en" : market.lang;
    const suggested = (await this.deps.serpCompetitors?.(site.host, market.country, l).catch(() => null)) ?? null;
    return { site: site.rootUrl, host: site.host, brand: brandFromHtml(page, site.host), country: market.country, lang: l, reachable: page !== null, competitors: (suggested ?? []).map(bare).filter((d) => d !== site.host && DOMAIN_RE.test(d)).slice(0, 3), competitorsNeedKey: suggested === null };
  }

  // ---- onboarding: 3) topics -> editable suggestions
  @Post("onboarding/suggest")
  @UseGuards(AuthGuard, TenantGuard)
  @HttpCode(200)
  async suggest(@Body() body: { brand?: string; topics?: string[]; locale?: string; lang?: string }) {
    const topics = (Array.isArray(body?.topics) ? body.topics : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 5);
    if (topics.length === 0) throw new BadRequestException("pick at least one topic");
    return { ...suggestPromptsAndKeywords({ brand: String(body?.brand ?? "").trim().slice(0, 80), topics, lang: lang(body?.lang ?? body?.locale) }), source: "template" };
  }

  /** Creates the project, competitors, keyword list and prompt list (cut to the plan's room, never failing the whole flow), then starts the first crawl and AI check. */
  @Post("onboarding/finish")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async finish(@Tenant() t: TenantCtx, @Body() body: { site?: string; brand?: string; country?: string; lang?: string; competitors?: string[]; prompts?: string[]; keywords?: string[] }) {
    const site = normaliseSite(String(body?.site ?? ""));
    if (!site) throw new BadRequestException("Enter your website address, for example example.com");
    const country = /^[A-Za-z]{2}$/.test(body?.country ?? "") ? body.country!.toUpperCase() : detectMarket(site.host).country;
    const l = lang(body?.lang);
    const brand = String(body?.brand ?? "").trim().slice(0, 120) || site.host;
    const clean = (a: unknown, max: number, len: number) => [...new Set((Array.isArray(a) ? a : []).map((x) => String(x).trim()).filter((x) => x && x.length <= len))].slice(0, max);
    const comps = clean(body?.competitors, 3, 253).map(bare).filter((d) => d !== site.host && DOMAIN_RE.test(d));
    let projectId: string, existing = false;
    const had = await this.tx(t, async (db) => (await db.query("SELECT id FROM projects WHERE domain = $1 AND archived_at IS NULL", [site.host])).rows[0]);   // the plan's project limit must not block re-running onboarding for a site that is already there
    if (had) { projectId = had.id; existing = true; } else try { projectId = (await new ProjectsController(this.pool).create(t, { name: brand, rootUrl: site.rootUrl, country, lang: l })).id; }
    catch (e) {
      const ex = (e as { getResponse?: () => { existingProjectId?: string } }).getResponse?.()?.existingProjectId;
      if (e instanceof ConflictException && ex) { projectId = ex; existing = true; } else throw e;
    }
    await this.tx(t, async (db) => { for (const d of comps) if (!(await db.query("SELECT 1 FROM competitors WHERE project_id = $1 AND domain = $2", [projectId, d])).rows[0]) await db.query("INSERT INTO competitors (org_id, project_id, domain) VALUES ($1,$2,$3)", [t.orgId, projectId, d]); });
    const truncated = { keywords: 0, prompts: 0 };
    const plan = await planOf(this.pool, t.orgId), usedNow = await orgUsage(this.pool, t.orgId);
    const room = (kind: "trackedKeywords" | "aiPrompts", want: number) => Math.max(0, Math.min(want, plan.limits ? plan.limits[kind] - usedNow[kind] : want));
    const kws = clean(body?.keywords, 50, 200), prompts = clean(body?.prompts, 50, 300);
    const kwRoom = room("trackedKeywords", kws.length), prRoom = room("aiPrompts", prompts.length);
    truncated.keywords = kws.length - kwRoom; truncated.prompts = prompts.length - prRoom;
    if (kwRoom > 0) await this.tx(t, async (db) => { const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,'Onboarding') RETURNING id", [t.orgId, projectId])).rows[0]; for (const k of kws.slice(0, kwRoom)) await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,$3,$4)", [t.orgId, set.id, k, l]); });
    let cohortId: string | null = null;
    if (prRoom > 0) {
      const c = await new GeoController(this.pool, this.aiQueue).create(t, projectId, { name: "Onboarding", lang: l, region: country, prompts: prompts.slice(0, prRoom), aliases: [{ alias: brand.length >= 2 ? brand : site.host, script: /[؀-ۿ]/.test(brand) ? "arabic" : "latin" }] });
      cohortId = c.id;
    }
    let runId: string | null = null, crawlError: string | null = null;
    try { runId = (await new WorkController(this.pool, this.queue).startCrawl(t, projectId, {})).id; } catch (e) { crawlError = (e as Error).message; }
    let aiCheck: "queued" | "needs_key" | "limit_reached" | "none" = "none";
    if (cohortId) { try { await new GeoController(this.pool, this.aiQueue).collect(t, cohortId); aiCheck = "queued"; } catch (e) { aiCheck = e instanceof ForbiddenException ? "limit_reached" : "needs_key"; } }
    return { projectId, existing, runId, crawlError, cohortId, aiCheck, truncated, competitors: comps.length };
  }

  // ---- project dashboard: one card per tool with its headline number or a single "Set up"
  @Get("projects/:projectId/tools")
  @UseGuards(AuthGuard, TenantGuard)
  async tools(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const one = async (sql: string) => (await db.query(sql, [projectId])).rows[0] ?? {};
      const run = await one("SELECT pages_crawled, finished_at FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1");
      const sev = await one("SELECT count(*)::int AS n FROM findings WHERE project_id = $1 AND state IN ('open','in_action') AND severity IN ('critical','high')");
      const kw = await one("SELECT count(*)::int AS n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1");
      const top = await one(`SELECT count(*)::int AS n FROM (SELECT DISTINCT ON (subject_id) status, value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' ORDER BY subject_id, observed_at DESC) x WHERE status = 'ok' AND (value->>'rank')::int BETWEEN 1 AND 10`);
      const coh = await one("SELECT count(*)::int AS n FROM prompt_cohorts WHERE project_id = $1");
      const ai = await one("SELECT count(*) FILTER (WHERE status = 'ok')::int AS answers, count(*) FILTER (WHERE status = 'ok' AND coalesce((corrected->>'mentionsBrand')::boolean, (extraction->>'mentionsBrand')::boolean, false))::int AS mentions FROM ai_answers WHERE project_id = $1 AND observed_at > now() - interval '28 days'");
      const bl = await one("SELECT jsonb_array_length(value->'domains')::int AS n FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot' AND status = 'ok' ORDER BY observed_at DESC LIMIT 1");
      const loc = await one("SELECT count(*)::int AS n FROM observations WHERE project_id = $1 AND subject_type IN ('local_grid_run','gbp_listing') AND status = 'ok'");
      return {
        audit: run.pages_crawled !== undefined ? { state: "ready", pages: run.pages_crawled as number, urgent: sev.n as number, at: run.finished_at ?? null } : { state: "setup" },
        rank: (kw.n as number) > 0 ? { state: "ready", tracked: kw.n as number, top10: top.n as number } : { state: "setup" },
        ai: (ai.answers as number) > 0 ? { state: "ready", answers: ai.answers as number, mentionRate: Math.round(((ai.mentions as number) / (ai.answers as number)) * 100) } : (coh.n as number) > 0 ? { state: "waiting" } : { state: "setup" },
        backlinks: bl.n !== undefined ? { state: "ready", domains: bl.n as number } : { state: "setup" },
        local: (loc.n as number) > 0 ? { state: "ready", checks: loc.n as number } : { state: "setup" },
        info_class: "observed",
      };
    });
  }

  // ---- competitors (up to 5 per project): used by AI visibility, backlink gaps and the Competitors tab
  @Get("projects/:projectId/competitors")
  @UseGuards(AuthGuard, TenantGuard)
  async competitors(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT id, domain FROM competitors WHERE project_id = $1 ORDER BY domain", [projectId])).rows;
    });
  }

  @Post("projects/:projectId/competitors")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  async addCompetitor(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { domain?: string }) {
    const domain = bare(String(body?.domain ?? ""));
    if (!DOMAIN_RE.test(domain) || domain.length > 253) throw new BadRequestException("enter a domain such as competitor.com");
    const added = await this.tx(t, async (db) => {
      const p = (await db.query("SELECT domain FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      if (p.domain === domain) throw new BadRequestException("that is your own site");
      if ((await db.query("SELECT 1 FROM competitors WHERE project_id = $1 AND domain = $2", [projectId, domain])).rows[0]) throw new ConflictException("already added");
      if ((await db.query("SELECT count(*)::int AS n FROM competitors WHERE project_id = $1", [projectId])).rows[0].n >= 5) throw new BadRequestException("up to 5 competitors per project");
      return (await db.query("INSERT INTO competitors (org_id, project_id, domain) VALUES ($1,$2,$3) RETURNING id, domain", [t.orgId, projectId, domain])).rows[0];
    });
    await this.pool.query("INSERT INTO sweep_index (kind, ref_id, org_id, project_id) VALUES ('competitors',$1,$2,$1) ON CONFLICT DO NOTHING", [projectId, t.orgId]);   // weekly competitor watch (plan 2T)
    return added;
  }

  @Post("competitors/:id/remove")
  @UseGuards(AuthGuard, TenantGuard)
  @Roles(...WRITE)
  @HttpCode(200)
  async removeCompetitor(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const r = await this.tx(t, async (db) => (await db.query("DELETE FROM competitors WHERE id = $1 RETURNING id", [id])).rows[0]);
    if (!r) throw new NotFoundException("competitor not found");
    return { removed: true };
  }

  // ---- getting-started wizard (6 steps), derived from the data so it resumes by itself
  @Get("projects/:projectId/onboarding-checklist")
  @UseGuards(AuthGuard, TenantGuard)
  async checklist(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const has = async (sql: string) => !!(await db.query(sql, [projectId])).rows[0];
      const count = async (sql: string) => Number((await db.query(sql, [projectId])).rows[0].n);
      return { ...checklistProgress({
        site: true,
        audit: await has("SELECT 1 FROM crawl_runs WHERE project_id = $1 AND status = 'completed' LIMIT 1"),
        google: await has("SELECT 1 FROM connectors WHERE project_id = $1 AND provider = 'google' AND status IN ('connected','partial') LIMIT 1"),
        keywords: await count("SELECT count(*)::int n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1") >= WIZARD_KEYWORDS,
        prompts: await count("SELECT count(*)::int n FROM prompts p JOIN prompt_cohorts c ON c.id = p.cohort_id WHERE c.project_id = $1 AND c.version = (SELECT max(version) FROM prompt_cohorts x WHERE x.project_id = c.project_id AND x.name = c.name)") >= WIZARD_PROMPTS,
        team: !!(await db.query("SELECT 1 FROM memberships WHERE org_id = $1 OFFSET 1 LIMIT 1", [t.orgId])).rows[0] || !!(await db.query("SELECT 1 FROM team_invites WHERE org_id = $1 LIMIT 1", [t.orgId])).rows[0],
      }), counts: { keywords: await count("SELECT count(*)::int n FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1"), prompts: await count("SELECT count(*)::int n FROM prompts p JOIN prompt_cohorts c ON c.id = p.cohort_id WHERE c.project_id = $1"), keywordsNeeded: WIZARD_KEYWORDS, promptsNeeded: WIZARD_PROMPTS } };
    });
  }
}
