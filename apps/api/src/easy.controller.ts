import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { withTenant, recordProgress, type Db } from "@ddseo/db";
import { crawl, type PageRecord } from "@ddseo/crawler";
import { RULES } from "@ddseo/audit-rules";
import { PAGE_LOCAL_RULES, detectMarket, doNext, fixListRows, guideFor, normaliseSite, progressSummary, toCsv, type Lang } from "@ddseo/shared";
import type pg from "pg";
import type { Response } from "express";
import { PUBLIC_DEPS, type PublicDeps } from "./public.controller.js";
import { CRAWL_QUEUE, type CrawlQueue } from "./queue.js";
import { RateLimiter, clientIp, enforce } from "./ratelimit.js";
import { ProjectsController } from "./controllers.js";
import { brandFor } from "./agency.controller.js";
import { projectAudit } from "./audit-model.js";
import { WorkController } from "./work.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const lang = (v: unknown): Lang => (v === "ar" ? "ar" : "en");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SHARE_DAYS = 30;
const MAX_RECHECK_URLS = 10;

type OpenFinding = { id: string; rule_id: string; severity: string; affected_count: number; title: string | null; recommendation: string | null };

/** Open findings of a project, severity first. */
async function openFindings(db: Db, projectId: string): Promise<OpenFinding[]> {
  return (await db.query<OpenFinding>(
    `SELECT id, rule_id, severity, affected_count, evidence->>'title' AS title, evidence->>'recommendation' AS recommendation
       FROM findings WHERE project_id = $1 AND state IN ('open','in_action')
      ORDER BY array_position(ARRAY['critical','high','medium','low'], severity), affected_count DESC`, [projectId])).rows;
}

/** Progress points (stored snapshots) plus the live count, so the number is right even before the next crawl. */
export async function progressFor(db: Db, projectId: string) {
  const snaps = (await db.query<{ at: Date; open_count: number; resolved_count: number }>("SELECT created_at AS at, open_count, resolved_count FROM progress_snapshots WHERE project_id = $1 ORDER BY created_at DESC LIMIT 60", [projectId])).rows.reverse();
  const live = (await db.query<{ open: number; resolved: number }>(
    "SELECT count(*) FILTER (WHERE state IN ('open','in_action'))::int AS open, count(*) FILTER (WHERE state = 'resolved')::int AS resolved FROM findings WHERE project_id = $1 AND severity IN ('critical','high')", [projectId])).rows[0]!;
  const points = snaps.map((s) => ({ at: s.at.toISOString(), open: s.open_count, resolved: s.resolved_count }));
  const last = points[points.length - 1];
  if (!last || last.open !== live.open || last.resolved !== live.resolved) points.push({ at: new Date().toISOString(), open: live.open, resolved: live.resolved });
  return { ...progressSummary(points), since: points[0]?.at ?? null, info_class: "observed" };
}

/** Easy mode: one-box start, "Do this next", progress, plain-language guide, single-page re-check, search, fix list, share links. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class EasyController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(CRAWL_QUEUE) private readonly queue: CrawlQueue, @Optional() @Inject(PUBLIC_DEPS) private readonly deps: PublicDeps = {}) {}

  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private async requireProject(db: Db, id: string) {
    const p = (await db.query<{ id: string; name: string; root_url: string }>("SELECT id, name, root_url FROM projects WHERE id = $1 AND archived_at IS NULL", [id])).rows[0];
    if (!p) throw new NotFoundException("project not found");
    return p;
  }

  // ---- one-box start: site -> project (market and language detected) -> first crawl
  @Post("projects/quick")
  @Roles(...WRITE)
  async quick(@Tenant() t: TenantCtx, @Body() body: { site?: string; locale?: string }) {
    const site = normaliseSite(String(body?.site ?? ""));
    if (!site) throw new BadRequestException("Enter your website address, for example example.com");
    const market = detectMarket(site.host, lang(body?.locale));
    const project = await new ProjectsController(this.pool).create(t, { name: site.host, rootUrl: site.rootUrl, country: market.country, lang: market.lang });
    try {
      const run = await new WorkController(this.pool, this.queue).startCrawl(t, project.id, {});
      return { projectId: project.id, runId: run.id, market, crawlError: null };
    } catch (e) {
      return { projectId: project.id, runId: null, market, crawlError: (e as Error).message };
    }
  }

  // ---- Overview: "Do this next" + progress
  @Get("projects/:projectId/easy")
  async easy(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") l?: string) {
    return this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      const open = await openFindings(db, projectId);
      const hasCrawl = !!(await db.query("SELECT 1 FROM crawl_runs WHERE project_id = $1 AND status = 'completed' LIMIT 1", [projectId])).rows[0];
      return {
        hasCrawl, info_class: "observed",
        doNext: doNext(open.map((f) => ({ id: f.id, ruleId: f.rule_id, severity: f.severity, affected: f.affected_count, title: f.title })), lang(l)).map(({ score: _s, ...x }) => x),
        progress: await progressFor(db, projectId),
      };
    });
  }

  // ---- plain-language finding guide
  @Get("findings/:id/guide")
  async guide(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Query("lang") l?: string) {
    return this.tx(t, async (db) => {
      const f = (await db.query("SELECT id, rule_id, evidence->>'title' AS title, evidence->>'recommendation' AS recommendation, state, affected_count FROM findings WHERE id = $1", [id])).rows[0];
      if (!f) throw new NotFoundException();
      return { findingId: f.id, ruleId: f.rule_id, state: f.state, affected: f.affected_count, guide: guideFor(f.rule_id, lang(l), { title: f.title, recommendation: f.recommendation }), info_class: "observed" };
    });
  }

  /** Fetches the affected page(s) again and runs only this rule on them. Rules that need the whole site queue a full crawl instead. */
  @Post("findings/:id/recheck")
  @Roles(...WRITE)
  @HttpCode(200)
  async recheck(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { url?: string }) {
    const f = await this.tx(t, async (db) => {
      const r = (await db.query("SELECT id, project_id, rule_id, state, affected_count FROM findings WHERE id = $1", [id])).rows[0];
      if (!r) throw new NotFoundException();
      const urls = (await db.query<{ url: string }>("SELECT url FROM finding_urls WHERE finding_id = $1 ORDER BY url", [id])).rows.map((x) => x.url);
      return { ...r, urls } as { id: string; project_id: string; rule_id: string; state: string; affected_count: number; urls: string[] };
    });
    if (f.state === "resolved" || f.state === "dismissed") return { outcome: "already_closed", state: f.state };
    if (!PAGE_LOCAL_RULES.has(f.rule_id)) {
      const run = await new WorkController(this.pool, this.queue).startCrawl(t, f.project_id, {});
      return { outcome: "full_crawl_queued", runId: run.id };
    }
    const rule = RULES.find((r) => r.id === f.rule_id);
    if (!rule) throw new ConflictException("rule not available");
    let targets = f.urls;
    if (body?.url !== undefined) { if (!f.urls.includes(body.url)) throw new BadRequestException("url is not affected by this finding"); targets = [body.url]; }
    const checked = targets.slice(0, MAX_RECHECK_URLS);
    const fixed: string[] = [], still: string[] = [], unknown: string[] = [];
    for (const url of checked) {
      const page = await this.fetchOne(url);
      if (!page || page.fetchStatus !== "ok") { unknown.push(url); continue; }
      const hits = rule.check({ pages: new Map([[page.url, page]]), sitemapUrls: new Set(), robotsStatus: null, robotsBlocked: [], externalStatus: new Map(), probes: {} });
      (hits.length ? still : fixed).push(url);
    }
    return this.tx(t, async (db) => {
      if (fixed.length) await db.query("DELETE FROM finding_urls WHERE finding_id = $1 AND url = ANY($2::text[])", [id, fixed]);
      const remaining = (await db.query<{ n: number }>("SELECT count(*)::int n FROM finding_urls WHERE finding_id = $1", [id])).rows[0]!.n;
      let resolved = false;
      if (fixed.length) {
        await db.query("UPDATE findings SET affected_count = $2 WHERE id = $1", [id, remaining]);
        if (remaining === 0 && unknown.length === 0 && still.length === 0) {
          resolved = true;
          await db.query("UPDATE findings SET state = 'resolved', resolved_at = now() WHERE id = $1", [id]);
          for (const a of (await db.query("SELECT id FROM actions WHERE finding_id = $1 AND technical_status IN ('in_progress','awaiting_verification')", [id])).rows) {
            await db.query("INSERT INTO validations (org_id, action_id, passed, evidence) VALUES ($1,$2,true,$3)", [t.orgId, a.id, JSON.stringify({ rule_id: f.rule_id, rechecked_urls: fixed, method: "page_recheck", before: f.affected_count, after: remaining })]);
            await db.query("UPDATE actions SET technical_status = 'verified' WHERE id = $1", [a.id]);
          }
        }
        await recordProgress(db, t.orgId, f.project_id, "recheck");
      }
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'finding.rechecked',$3,$4)", [t.orgId, t.userId, id, JSON.stringify({ fixed: fixed.length, still: still.length, unknown: unknown.length })]);
      const outcome = resolved ? "fixed" : fixed.length ? "partly_fixed" : still.length ? "still_present" : "unknown";
      return { outcome, fixed, stillPresent: still, unknown, remaining, checkedOnly: checked.length < targets.length ? checked.length : undefined, state: resolved ? "resolved" : f.state };
    });
  }

  private async fetchOne(url: string): Promise<PageRecord | null> {
    let page: PageRecord | null = null;
    try {
      await crawl({ startUrl: url, maxPages: 1, maxDepth: 0, concurrency: 1, useSitemap: false, perHostIntervalMs: this.deps.perHostIntervalMs ?? 500, guard: this.deps.guard, userAgent: process.env.CRAWL_USER_AGENT, onPage: (p) => { page ??= p; } });
    } catch { return null; }
    return page;
  }

  // ---- command palette search (findings; pages and projects are listed by the app)
  @Get("projects/:projectId/search")
  async search(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("q") q = "") {
    const term = String(q).trim().slice(0, 80);
    if (term.length < 2) return [];
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.tx(t, async (db) => (await db.query(
      `SELECT id, rule_id, severity, state, evidence->>'title' AS title FROM findings
        WHERE project_id = $1 AND (evidence->>'title' ILIKE $2 OR rule_id ILIKE $2) ORDER BY array_position(ARRAY['critical','high','medium','low'], severity), affected_count DESC LIMIT 8`, [projectId, like])).rows);
  }

  // ---- "Download fix list" for developers: CSV, or print-ready HTML (Save as PDF in the browser)
  @Get("projects/:projectId/fix-list")
  async fixList(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Query("lang") l: string | undefined, @Res() res: Response) {
    const L = lang(l);
    const { project, items } = await this.tx(t, async (db) => {
      const project = await this.requireProject(db, projectId);
      const open = await openFindings(db, projectId);
      const urls = new Map<string, string[]>();
      for (const r of (await db.query<{ finding_id: string; url: string }>("SELECT fu.finding_id, fu.url FROM finding_urls fu JOIN findings f ON f.id = fu.finding_id WHERE f.project_id = $1 AND f.state IN ('open','in_action') ORDER BY fu.url", [projectId])).rows) { const a = urls.get(r.finding_id) ?? []; if (a.length < 5) a.push(r.url); urls.set(r.finding_id, a); }
      return { project, items: open.map((f) => { const g = guideFor(f.rule_id, L, { title: f.title ?? undefined, recommendation: f.recommendation ?? undefined }); return { severity: f.severity, ruleId: f.rule_id, title: f.title ?? f.rule_id, affected: f.affected_count, effort: g.effort, urls: urls.get(f.id) ?? [], steps: g.steps, what: g.what, snippet: g.snippet }; }) };
    });
    const name = `ddseo-fix-list-${new URL(project.root_url).hostname.replace(/[^a-z0-9.-]/gi, "")}`;
    res.setHeader("x-content-type-options", "nosniff");
    if (format === "html" || format === "pdf") {
      const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
      const ar = L === "ar";
      const rows = items.map((i) => `<section><h2>${esc(i.title)} <small>${esc(i.severity)} · ${i.affected} ${ar ? "صفحة" : "pages"}</small></h2><p>${esc(i.what)}</p><ol>${i.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>${i.snippet ? `<pre>${esc(i.snippet)}</pre>` : ""}${i.urls.length ? `<p class="u">${i.urls.map(esc).join("<br>")}</p>` : ""}</section>`).join("");
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      res.end(`<!doctype html><html lang="${L}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(name)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;color:#0b1b3f}h1{font-size:22px}h2{font-size:16px;margin:0}small{color:#475569;font-weight:400}section{border-top:1px solid #e2e8f0;padding:.8rem 0;break-inside:avoid}pre{background:#f5f7fb;padding:.6rem;white-space:pre-wrap;direction:ltr}.u{color:#475569;font-size:12px;direction:ltr}@media print{.noprint{display:none}}</style></head><body><h1>${ar ? "قائمة الإصلاحات" : "Fix list"}: ${esc(project.name)}</h1><p class="noprint">${ar ? "للحفظ كملف PDF استخدم طباعة المتصفح." : "To save as PDF, use your browser's Print and choose Save as PDF."}</p>${rows || `<p>${ar ? "لا توجد مشكلات مفتوحة." : "No open issues."}</p>`}</body></html>`);
      return;
    }
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="${name}.csv"`);
    res.end("﻿" + (items.length ? toCsv(fixListRows(items, L)) : "severity,issue,pages_affected,effort,how_to_fix,example_pages\r\n"));
  }

  // ---- white-label report: print-ready HTML with the agency's logo, name and colour (Save as PDF in the browser). Plain DDSEO branding when none is set.
  @Get("projects/:projectId/white-label-report")
  async whiteLabel(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") l: string | undefined, @Res() res: Response) {
    const L = lang(l), ar = L === "ar";
    const v = await this.tx(t, async (db) => { await this.requireProject(db, projectId); return shareView(db, projectId, L); });
    const brand = await brandFor(this.pool, t.orgId);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const colour = brand?.colour ?? "#0f766e", name = brand?.name ?? "DDSEO";
    const sev = ["critical", "high", "medium", "low"].map((s) => `<td><b>${v.bySeverity[s] ?? 0}</b><br>${esc(s)}</td>`).join("");
    const rows = v.issues.map((i) => `<section><h2>${esc(i.title)} <small>${esc(i.severity)} · ${i.affected} ${ar ? "صفحة" : "pages"} · ${esc(i.effort)}</small></h2><p>${esc(i.what)}</p><ol>${i.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>`).join("");
    const pct = v.progress.percent;
    const LAB: Record<string, [string, string]> = {"crawl":["1 Crawl","1 الزحف"],"speed":["2 Speed and mobile","2 السرعة والجوال"],"titles":["3 Titles and headings","3 العناوين والترويسات"],"content":["4 Content gaps","4 فجوات المحتوى"],"links":["5 Links and indexing","5 الروابط والفهرسة"],"plan":["6 Action plan","6 خطة العمل"]};
    const stTxt = (k: string) => (k === "ok" ? (ar ? "لا مشكلات" : "No issues found") : k === "issues" ? (ar ? "مشكلات" : "Issues found") : ar ? "لا بيانات بعد (لم تُقس، وليست صفراً)" : "No data yet (not measured, not zero)");
    const steps = v.audit.steps.map((s) => `<section><h2>${esc(LAB[s.key]![ar ? 1 : 0])} <small>${esc(stTxt(s.status))}</small></h2>${s.top.length ? `<ul>${s.top.map((i) => `<li>${esc(i.title)} (${i.count})</li>`).join("")}</ul>` : ""}${s.fix ? `<p><b>${ar ? "الإصلاح" : "Fix"}:</b> ${esc(s.fix)}</p>` : ""}</section>`).join("");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    res.end(`<!doctype html><html lang="${L}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(name)} - ${esc(v.project.name)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:820px;margin:2rem auto;padding:0 1rem;color:#0b1b3f}header{display:flex;align-items:center;gap:1rem;border-bottom:4px solid ${colour};padding-bottom:.8rem}header img{max-height:56px;max-width:180px}h1{font-size:22px;margin:0}h2{font-size:16px;margin:0}small{color:#475569;font-weight:400}section{border-top:1px solid #e2e8f0;padding:.8rem 0;break-inside:avoid}table{border-collapse:collapse;margin:1rem 0}td{border:1px solid #e2e8f0;padding:.5rem 1rem;text-align:center}.bar{height:8px;background:#e2e8f0;border-radius:4px}.bar i{display:block;height:8px;background:${colour};border-radius:4px}.foot{color:#475569;font-size:12px;margin-top:2rem}@media print{.noprint{display:none}}</style></head><body><header>${brand?.logo ? `<img src="${brand.logo}" alt="">` : ""}<div><h1>${esc(name)}</h1><div>${esc(v.project.name)} · ${esc(v.project.url)}</div></div></header><p class="noprint">${ar ? "للحفظ كملف PDF استخدم طباعة المتصفح." : "To save as PDF, use your browser's Print and choose Save as PDF."}</p>${steps}<h2>${ar ? "ملخص" : "Summary"}</h2>${pct === null ? "" : `<div class="bar"><i style="width:${Math.round(pct)}%"></i></div><p>${ar ? "نسبة المشكلات الحرجة والعالية المُصلحة" : "Critical and high issues fixed"}: ${Math.round(pct)}%</p>`}<table><tr>${sev}</tr></table>${rows || `<p>${ar ? "لا توجد مشكلات مفتوحة." : "No open issues."}</p>`}<p class="foot">${v.lastCrawl ? esc(new Date(v.lastCrawl.finishedAt ?? Date.now()).toISOString().slice(0, 10)) : ""} · ${ar ? "بيانات مرصودة من فحص الموقع." : "Observed from a crawl of the site."}</p></body></html>`);
  }

  // ---- one-click shareable read-only report link (30 days, revocable)
  @Post("projects/:projectId/report-share")
  @Roles(...WRITE)
  async share(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body?: { days?: number }) {
    const token = randomBytes(24).toString("base64url");
    const days = [7, 30, 90].includes(Number(body?.days)) ? Number(body?.days) : SHARE_DAYS;
    const expires = new Date(Date.now() + days * 86_400_000);
    await this.unshare(t, projectId);   // one active link per project: a new link replaces the old one
    await this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      await db.query("INSERT INTO report_shares (org_id, project_id, token_hash, created_by, expires_at) VALUES ($1,$2,$3,$4,$5)", [t.orgId, projectId, sha(token), t.userId, expires]);
    });
    await this.pool.query("INSERT INTO report_share_index (token_hash, org_id, project_id, expires_at) VALUES ($1,$2,$3,$4)", [sha(token), t.orgId, projectId, expires]);
    return { token, path: `/shared/${token}`, expiresAt: expires.toISOString() };
  }

  /** Is the public link on, and until when? (The link itself is shown once, when created.) */
  @Get("projects/:projectId/report-share")
  async shareStatus(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      const r = (await db.query<{ expires_at: Date }>("SELECT expires_at FROM report_shares WHERE project_id = $1 AND expires_at > now() ORDER BY expires_at DESC LIMIT 1", [projectId])).rows[0];
      if (!r) return { active: false, expiresAt: null, viewCount: 0, lastViewedAt: null };
      const v = (await this.pool.query<{ view_count: number; last_viewed_at: Date | null }>("SELECT view_count, last_viewed_at FROM report_share_index WHERE org_id = $1 AND project_id = $2 AND expires_at > now() ORDER BY expires_at DESC LIMIT 1", [t.orgId, projectId])).rows[0];
      return { active: true, expiresAt: r.expires_at, viewCount: v?.view_count ?? 0, lastViewedAt: v?.last_viewed_at ?? null };
    });
  }

  @Delete("projects/:projectId/report-share")
  @Roles(...WRITE)
  @HttpCode(200)
  async unshare(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const hashes = await this.tx(t, async (db) => (await db.query<{ token_hash: string }>("DELETE FROM report_shares WHERE project_id = $1 RETURNING token_hash", [projectId])).rows.map((r) => r.token_hash));
    if (hashes.length) await this.pool.query("DELETE FROM report_share_index WHERE token_hash = ANY($1::text[]) AND org_id = $2", [hashes, t.orgId]);
    return { revoked: hashes.length };
  }
}

/** The read-only report data behind share links and the white-label report. Counts, guides and the site's own page addresses only. */
export async function shareView(db: Db, projectId: string, L: Lang) {
    const p = (await db.query<{ name: string; root_url: string; is_demo: boolean }>("SELECT name, root_url, is_demo FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0];
    if (!p) throw new NotFoundException("This link has expired or was turned off.");
    const open = await openFindings(db, projectId);
    const bySeverity: Record<string, number> = {};
    for (const f of open) bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    const last = (await db.query<{ finished_at: Date | null; pages_crawled: number }>("SELECT finished_at, pages_crawled FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0] ?? null;
    return {
      info_class: "observed", isDemo: p.is_demo, project: { name: p.name, url: p.root_url }, lastCrawl: last ? { finishedAt: last.finished_at, pages: last.pages_crawled } : null,
      bySeverity, progress: await progressFor(db, projectId), audit: await projectAudit(db, projectId, L),
      doNext: doNext(open.map((f) => ({ id: f.id, ruleId: f.rule_id, severity: f.severity, affected: f.affected_count, title: f.title })), L, 3).map(({ score: _s, ...x }) => x),
      issues: open.slice(0, 25).map((f) => { const g = guideFor(f.rule_id, L, { title: f.title ?? undefined, recommendation: f.recommendation ?? undefined }); return { severity: f.severity, title: f.title ?? f.rule_id, affected: f.affected_count, what: g.what, why: g.why, steps: g.steps, effort: g.effort }; }),
    };
}

/** Public read-only view behind a share link. No login; the token is the only key and expires. Never exposes anything but counts, guides and the site's own page addresses. */
@Controller("api/public")
export class SharedReportController {
  private readonly limiter: RateLimiter;
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(PUBLIC_DEPS) deps: PublicDeps = {}) { this.limiter = deps.limiter ?? new RateLimiter(); }

  @Get("shared/:token")
  async view(@Req() req: never, @Res({ passthrough: true }) res: Response, @Param("token") token: string, @Query("lang") l?: string) {
    // never cached or indexed; the token is only looked up by its SHA-256 hash (indexed equality, the secret is never string-compared)
    res.setHeader("cache-control", "no-store"); res.setHeader("x-robots-tag", "noindex, nofollow, noarchive"); res.setHeader("referrer-policy", "no-referrer");
    enforce(this.limiter, "shared", clientIp(req), 120, 60_000);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException("This link is not valid.");
    const idx = (await this.pool.query<{ org_id: string; project_id: string }>("UPDATE report_share_index SET view_count = view_count + 1, last_viewed_at = now() WHERE token_hash = $1 AND expires_at > now() RETURNING org_id, project_id", [sha(token)])).rows[0];
    if (!idx) throw new NotFoundException("This link has expired or was turned off.");
    const L = lang(l);
    const view = await withTenant(idx.org_id, (db) => shareView(db, idx.project_id, L), this.pool);
    return { ...view, brand: await brandFor(this.pool, idx.org_id) };
  }
}

/** Per-user settings: weekly "Your SEO this week" email and the language it is written in. Only ever the signed-in user's own row. */
@Controller("api/account/prefs")
@UseGuards(AuthGuard)
export class PrefsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  @Get()
  async get(@UserId() userId: string) {
    const r = (await this.pool.query("SELECT weekly_email, locale FROM user_prefs WHERE user_id = $1", [userId])).rows[0];
    return { weeklyEmail: r?.weekly_email ?? true, locale: r?.locale ?? "en" };
  }
  @Put()
  async put(@UserId() userId: string, @Body() body: { weeklyEmail?: boolean; locale?: string }) {
    if (body?.weeklyEmail !== undefined && typeof body.weeklyEmail !== "boolean") throw new BadRequestException("weeklyEmail must be true or false");
    if (body?.locale !== undefined && body.locale !== "en" && body.locale !== "ar") throw new BadRequestException("locale must be en or ar");
    const r = (await this.pool.query(
      `INSERT INTO user_prefs (user_id, weekly_email, locale) VALUES ($1, coalesce($2, true), coalesce($3, 'en'))
       ON CONFLICT (user_id) DO UPDATE SET weekly_email = coalesce($2, user_prefs.weekly_email), locale = coalesce($3, user_prefs.locale), updated_at = now()
       RETURNING weekly_email, locale`, [userId, body?.weeklyEmail ?? null, body?.locale ?? null])).rows[0];
    return { weeklyEmail: r.weekly_email, locale: r.locale };
  }
}
