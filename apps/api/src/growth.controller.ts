import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { EMPTY_VOICE, buildMergePlans, checkVoice, page2Opportunities, parseVoice, toCsv, type Lang } from "@ddseo/shared";
import type pg from "pg";
import type { Response } from "express";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const lang = (v: unknown): Lang => (v === "ar" ? "ar" : "en");
type Qp = { query: string; page: string; clicks: number; impressions: number; position: number };

/** Page-2 finder, merge planner and brand voice (plan 2S). Everything here is read from stored observations; nothing is changed on the customer's site. */
@Controller("api/projects/:projectId")
@UseGuards(AuthGuard, TenantGuard)
export class GrowthController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, projectId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return fn(db);
    }, this.pool);
  }
  private async gsc(db: Db, projectId: string): Promise<Qp[]> {
    return (await db.query<{ value: Qp }>(`SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page')`, [projectId])).rows.map((r) => r.value);
  }

  // ---- Page-2 finder: keywords at positions 11-20 with the ranking URL and the gap to page 1
  @Get("quick-wins")
  async quickWins(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const ranks = (await db.query<{ kw: string; rank: number | null; url: string | null }>("SELECT DISTINCT ON (subject_id) subject_id AS kw, (value->>'rank')::int AS rank, value->>'url' AS url FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const gsc = await this.gsc(db, projectId);
      return {
        items: page2Opportunities(ranks.map((r) => ({ keyword: r.kw, rank: r.rank, url: r.url })), gsc),
        sources: { rankTracker: ranks.length > 0, searchConsole: gsc.length > 0 },
        note: "Rank-tracker positions are observed checks; Search Console positions are averages (connected data). The gap is how many places to climb to reach page 1.",
      };
    });
  }

  // ---- Merge planner
  @Get("merge-plans")
  async plans(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => (await db.query("SELECT id, topic, keeper_url AS \"keeperUrl\", members, outline, redirects, status, decided_at AS \"decidedAt\", created_at AS \"createdAt\" FROM merge_plans WHERE project_id = $1 ORDER BY (status = 'proposed') DESC, created_at DESC", [projectId])).rows);
  }

  /** Looks for pages that compete or repeat each other and stores proposals. Decided plans are never overwritten. */
  @Post("merge-plans/suggest")
  @Roles(...WRITE)
  @HttpCode(200)
  async suggest(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") l?: string) {
    return this.tx(t, projectId, async (db) => {
      const gsc = await this.gsc(db, projectId);
      const byQuery = new Map<string, Qp[]>();
      for (const r of gsc) if (r.impressions >= 10) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
      const cannibalisation = [...byQuery].filter(([, rs]) => new Set(rs.map((r) => r.page)).size >= 2).map(([query, rs]) => ({ query, pages: rs.map((r) => ({ page: r.page, impressions: r.impressions, clicks: r.clicks })) }));
      const per = new Map<string, { clicks: number; impressions: number }>();
      for (const r of gsc) { const x = per.get(r.page) ?? { clicks: 0, impressions: 0 }; x.clicks += r.clicks; x.impressions += r.impressions; per.set(r.page, x); }
      const weak = (await db.query<{ url: string; rule_id: string }>("SELECT fu.url, f.rule_id FROM findings f JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') AND f.rule_id IN ('thin-page-vs-template','thin-collection-page','near-duplicate-content') LIMIT 500", [projectId])).rows
        .map((r) => ({ url: r.url, reason: r.rule_id === "near-duplicate-content" ? ("duplicate" as const) : ("thin" as const) }));
      const proposals = buildMergePlans({ cannibalisation, weak, known: [...per].map(([url, v]) => ({ url, ...v })), lang: lang(l) });
      for (const p of proposals) {
        await db.query(
          `INSERT INTO merge_plans (org_id, project_id, topic, keeper_url, members, outline, redirects) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (project_id, keeper_url) DO UPDATE SET topic = EXCLUDED.topic, members = EXCLUDED.members, outline = EXCLUDED.outline, redirects = EXCLUDED.redirects WHERE merge_plans.status = 'proposed'`,
          [t.orgId, projectId, p.topic, p.keeper, JSON.stringify(p.members), JSON.stringify(p.outline), JSON.stringify(p.redirects)]);
      }
      return { proposed: proposals.length, sources: { searchConsole: gsc.length > 0 } };
    });
  }

  /** Approval queue: approving records the decision and unlocks the 301 map download. DDSEO never redirects by itself. */
  @Patch("merge-plans/:id")
  @Roles(...WRITE)
  async decide(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: { status?: string }) {
    if (body?.status !== "approved" && body?.status !== "dismissed") throw new BadRequestException("status must be approved or dismissed");
    return this.tx(t, projectId, async (db) => {
      const r = (await db.query("UPDATE merge_plans SET status = $3, decided_by = $4, decided_at = now() WHERE id = $1 AND project_id = $2 RETURNING id, status", [id, projectId, body.status, userId])).rows[0];
      if (!r) throw new NotFoundException("plan not found");
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'merge_plan.decided',$3,$4)", [t.orgId, userId, id, JSON.stringify({ status: body.status })]);
      return r;
    });
  }

  @Get("merge-plans/:id/redirects.csv")
  async redirects(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    const p = await this.tx(t, projectId, async (db) => (await db.query<{ status: string; redirects: { from: string; to: string; status: number }[] }>("SELECT status, redirects FROM merge_plans WHERE id = $1 AND project_id = $2", [id, projectId])).rows[0]);
    if (!p) throw new NotFoundException("plan not found");
    if (p.status !== "approved") throw new BadRequestException("Approve the plan first. The 301 map is for a person to apply on the site.");
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", 'attachment; filename="ddseo-301-map.csv"');
    res.setHeader("x-content-type-options", "nosniff");
    res.end("﻿" + toCsv(p.redirects.map((r) => ({ from: r.from, to: r.to, status: r.status }))));
  }

  // ---- Brand voice
  @Get("brand-voice")
  async voice(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => { const r = (await db.query("SELECT voice, updated_at FROM brand_voice WHERE project_id = $1", [projectId])).rows[0]; return { voice: r ? parseVoice(r.voice) : EMPTY_VOICE, saved: !!r, updatedAt: r?.updated_at ?? null }; });
  }

  @Put("brand-voice")
  @Roles(...WRITE)
  async setVoice(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown) {
    const voice = parseVoice(body);
    return this.tx(t, projectId, async (db) => {
      await db.query(`INSERT INTO brand_voice (org_id, project_id, voice, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (project_id) DO UPDATE SET voice = EXCLUDED.voice, updated_by = EXCLUDED.updated_by, updated_at = now()`, [t.orgId, projectId, JSON.stringify(voice), userId]);
      return { voice };
    });
  }

  /** Checks any text against the saved voice. Flags only; nothing is rewritten. */
  @Post("brand-voice/check")
  @HttpCode(200)
  async check(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { text?: string; kind?: string; lang?: string }) {
    const text = typeof body?.text === "string" ? body.text.slice(0, 20_000) : "";
    if (!text.trim()) throw new BadRequestException("text required");
    return this.tx(t, projectId, async (db) => {
      const r = (await db.query("SELECT voice FROM brand_voice WHERE project_id = $1", [projectId])).rows[0];
      if (!r) return { configured: false, flags: [] };
      const L = lang(body?.lang);
      return { configured: true, flags: checkVoice(text, parseVoice(r.voice), body?.kind === "title" ? "title" : "draft").map((f) => ({ kind: f.kind, detail: f.detail ?? null, message: f.message[L] })) };
    });
  }
}
