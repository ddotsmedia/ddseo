import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { buildClientAudit, bestLiveTarget, canonicalPlan, chainPairs, collapseRedirects, cwvFixes, cwvSort, CWV_SAMPLE, REDIRECT_FORMATS, redirectExport, type AuditIssue, type AuditSeverity, type AuditStepInput, type CollapsedRedirect, type PsiPage, type RedirectFormat } from "@ddseo/shared";
import type pg from "pg";
import type { Response } from "express";
import { projectAudit } from "./audit-model.js";
import { brandFor } from "./agency.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const lang = (v: unknown): "en" | "ar" => (v === "ar" ? "ar" : "en");
const DUP_RULES = ["title-duplicate", "meta-description-duplicate", "url-case-duplicate", "url-trailing-slash-duplicate", "url-host-variant-duplicate", "near-duplicate-content"];

/** Complete SEO chunk C4a (plan 2Z S7-S10). Approval queues and read-only views. DDSEO never changes a customer site. */
@Controller("api/projects/:projectId")
@UseGuards(AuthGuard, TenantGuard)
export class C4aController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, projectId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return fn(db);
    }, this.pool);
  }
  private async latestRun(db: Db, projectId: string): Promise<string | undefined> {
    return (await db.query<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0]?.id;
  }
  private async live(db: Db, runId: string): Promise<string[]> {
    return (await db.query<{ url: string }>("SELECT url FROM crawl_pages WHERE crawl_run_id = $1 AND status_code = 200 AND fetch_status = 'ok' LIMIT 5000", [runId])).rows.map((r) => r.url);
  }

  // ---- Approval queue (shared by redirect cleanup and duplicate fixes)
  @Get("fix-queue")
  async queue(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("kind") kind?: string) {
    return this.tx(t, projectId, async (db) => (await db.query("SELECT id, kind, group_key AS \"groupKey\", title, payload, status, decided_at AS \"decidedAt\", created_at AS \"createdAt\" FROM fix_queue WHERE project_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY (status = 'proposed') DESC, created_at DESC LIMIT 500", [projectId, kind === "redirect_cleanup" || kind === "canonical" ? kind : null])).rows);
  }

  @Patch("fix-queue/:id")
  @Roles(...WRITE)
  async decide(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: { status?: string }) {
    if (body?.status !== "approved" && body?.status !== "dismissed") throw new BadRequestException("status must be approved or dismissed");
    return this.tx(t, projectId, async (db) => {
      const r = (await db.query("UPDATE fix_queue SET status = $3, decided_by = $4, decided_at = now() WHERE id = $1 AND project_id = $2 RETURNING id, status", [id, projectId, body.status, userId])).rows[0];
      if (!r) throw new NotFoundException("item not found");
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'fix_queue.decided',$3,$4)", [t.orgId, userId, id, JSON.stringify({ status: body.status })]);
      return r;
    });
  }

  // ---- S7 Redirect and 404 cleanup
  /** Builds one batch from redirect chains, broken URLs and (for each broken URL) the closest live page. Approved batches are kept as they are. */
  @Post("redirect-cleanup/suggest")
  @Roles(...WRITE)
  @HttpCode(200)
  async suggestRedirects(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const chains = (await db.query<{ url: string; hops: string[] }>("SELECT fu.url, fu.detail->'hops' AS hops FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') AND f.rule_id = 'redirect-chain' LIMIT 2000", [projectId])).rows;
      const broken = (await db.query<{ url: string }>("SELECT DISTINCT fu.url FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') AND f.rule_id IN ('http-error-status','broken-internal-link') LIMIT 2000", [projectId])).rows.map((r) => r.url);
      const runId = await this.latestRun(db, projectId);
      const liveUrls = runId ? await this.live(db, runId) : [];
      const pairs = chains.flatMap((c) => { const hops = Array.isArray(c.hops) ? c.hops : []; return chainPairs(hops[0] === c.url ? hops : [c.url, ...hops]); });
      const needsTarget: string[] = [];
      for (const u of broken) {
        const best = bestLiveTarget(u, liveUrls);
        if (best.to) pairs.push({ from: u, to: best.to }); else needsTarget.push(u);
      }
      const { rows, loops } = collapseRedirects(pairs);
      const payload = { rows, loops, needsTarget, sources: { chains: chains.length, brokenUrls: broken.length, liveChecked: liveUrls.length } };
      const title = `${rows.length} redirect(s) ready, ${needsTarget.length} need a person`;
      const saved = (await db.query("INSERT INTO fix_queue (org_id, project_id, kind, group_key, title, payload) VALUES ($1,$2,'redirect_cleanup','site',$3,$4) ON CONFLICT (project_id, kind, group_key) DO UPDATE SET title = EXCLUDED.title, payload = EXCLUDED.payload WHERE fix_queue.status = 'proposed' RETURNING id, status", [t.orgId, projectId, title, JSON.stringify(payload)])).rows[0];
      return { id: saved?.id ?? null, updated: !!saved, kept: saved ? undefined : "An approved batch is kept. Start a new cleanup after the next crawl.", ready: rows.length, loops: loops.length, needsTarget: needsTarget.length, sources: payload.sources };
    });
  }

  /** Preview (any status, `preview=1`) or file download (approved only). Formats: nginx, apache, cloudflare, vercel, netlify, wordpress. */
  @Get("fix-queue/:id/export")
  async exportRedirects(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("id", ParseUUIDPipe) id: string, @Query("format") format: string, @Query("preview") preview: string, @Res({ passthrough: false }) res: Response) {
    const f = (REDIRECT_FORMATS as readonly string[]).includes(format) ? (format as RedirectFormat) : null;
    if (!f) throw new BadRequestException(`format must be one of ${REDIRECT_FORMATS.join(", ")}`);
    const row = await this.tx(t, projectId, async (db) => (await db.query<{ kind: string; status: string; payload: { rows: CollapsedRedirect[] } }>("SELECT kind, status, payload FROM fix_queue WHERE id = $1 AND project_id = $2", [id, projectId])).rows[0]);
    if (!row || row.kind !== "redirect_cleanup") throw new NotFoundException("batch not found");
    const out = redirectExport(row.payload.rows, f);
    if (preview === "1") { res.json({ status: row.status, approved: row.status === "approved", ...out }); return; }
    if (row.status !== "approved") throw new BadRequestException("Approve the batch first. The export is for a person to apply on the site.");
    res.setHeader("content-type", out.contentType);
    res.setHeader("content-disposition", `attachment; filename="${out.filename}"`);
    res.setHeader("x-content-type-options", "nosniff");
    res.end("﻿" + out.body);
  }

  // ---- S9 Duplicate fixes: one canonical proposal per duplicate finding
  @Post("duplicate-fixes/suggest")
  @Roles(...WRITE)
  @HttpCode(200)
  async suggestDuplicates(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const runId = await this.latestRun(db, projectId);
      const groups = (await db.query<{ id: string; rule_id: string; urls: string[] }>("SELECT f.id, f.rule_id, array_agg(fu.url) AS urls FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') AND f.rule_id = ANY($2::text[]) GROUP BY f.id, f.rule_id LIMIT 500", [projectId, DUP_RULES])).rows;
      const pages = runId ? (await db.query<{ url: string; status_code: number | null; canonical: string | null; meta_robots: string | null }>("SELECT url, status_code, canonical, meta_robots FROM crawl_pages WHERE crawl_run_id = $1 AND url = ANY($2::text[])", [runId, [...new Set(groups.flatMap((g) => g.urls))]])).rows : [];
      const byUrl = new Map(pages.map((p) => [p.url, p]));
      // Sitemap membership: known only when the run read a sitemap; an empty list is "not read" (null), never "not in sitemap".
      const sm = runId ? (await db.query<{ sitemap_urls: string[] | null }>("SELECT sitemap_urls FROM crawl_runs WHERE id = $1", [runId])).rows[0]?.sitemap_urls ?? [] : [];
      const smSet = sm.length ? new Set(sm) : null;
      let proposed = 0;
      for (const g of groups) {
        const plan = canonicalPlan(g.urls.map((url) => { const p = byUrl.get(url); return { url, status: p?.status_code ?? null, canonical: p?.canonical ?? null, noindex: p ? /noindex/i.test(p.meta_robots ?? "") : null, inSitemap: smSet ? smSet.has(url) : null }; }));
        if (!plan) continue;
        proposed++;
        await db.query("INSERT INTO fix_queue (org_id, project_id, kind, group_key, title, payload) VALUES ($1,$2,'canonical',$3,$4,$5) ON CONFLICT (project_id, kind, group_key) DO UPDATE SET title = EXCLUDED.title, payload = EXCLUDED.payload WHERE fix_queue.status = 'proposed'",
          [t.orgId, projectId, g.id, `${g.urls.length} duplicate URLs: ${plan.target ?? "no clear target"}`, JSON.stringify({ ruleId: g.rule_id, plan })]);
      }
      return { proposed, sources: { duplicateFindings: groups.length, crawlChecked: pages.length > 0 } };
    });
  }

  // ---- S8 Core Web Vitals fix list per page
  @Get("cwv-fixes")
  async cwv(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") l?: string) {
    return this.tx(t, projectId, async (db) => {
      const rows = (await db.query<{ value: PsiPage }>("SELECT DISTINCT ON (subject_id) value FROM observations WHERE project_id = $1 AND subject_type = 'psi_page' AND status = 'ok' ORDER BY subject_id, observed_at DESC LIMIT 500", [projectId])).rows.map((r) => r.value);
      const observed = rows.length > 0;
      const pages = observed ? rows : CWV_SAMPLE;
      return {
        source: observed ? "observed" : "sample",
        sample: !observed,
        note: observed ? "PageSpeed Insights lab and field data. Savings are estimates from the audit, not guarantees." : "Sample pages until PAGESPEED_API_KEY is added. Savings are estimates.",
        pages: cwvSort(pages.map((p) => cwvFixes(p, lang(l)))),
      };
    });
  }

  // ---- S10 Six-step client audit (no overall score)
  @Get("client-audit")
  async clientAudit(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") l?: string) {
    const L = lang(l);
    const audit = await this.tx(t, projectId, (db) => projectAudit(db, projectId, L));
    return { ...audit, brand: await brandFor(this.pool, t.orgId) };
  }
}
