import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Put, Post, Query, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { brandClarity, conceptGaps, correctionChecklist, crawlerVerdict, routineState, ROUTINE_ITEMS, ROUTINE_VERSION, type AutoKey, type BotAccess, type BrandFacts, type ClarityAnswer } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const CHECK_KINDS = ["manual_action", "security_issue", "sitemap_review", "discover_review"] as const;
const CHECK_STATUS = ["none", "action_needed", "resolved"] as const;
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

/** AI search (C7a): routine checklist, crawler access split, brand clarity per model, owner-dated Search Console checks. Observed or stored data only; missing = no_data. */
@Controller("api/projects/:projectId")
@UseGuards(AuthGuard, TenantGuard)
export class AiSearchController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, projectId: string, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return fn(db);
    }, this.pool);
  }

  @Get("ai-routine")
  routine(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const r = (await db.query<Record<AutoKey, Date | null>>(`SELECT
        (SELECT max(observed_at) FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo) AS prompts_run,
        (SELECT max(observed_at) FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo AND jsonb_array_length(coalesce(citations, '[]'::jsonb)) > 0) AS citations_checked,
        (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'ai_bot_access' AND status = 'ok') AS crawler_access,
        (SELECT max(observed_at) FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo AND answer_text IS NOT NULL) AS brand_clarity,
        (SELECT max(updated_at) FROM brand_facts WHERE project_id = $1) AS brand_facts`, [projectId])).rows[0]!;
      const observed = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, iso(v)])) as Partial<Record<AutoKey, string | null>>;
      const ticks = Object.fromEntries((await db.query<{ item_key: string; ticked_at: Date }>("SELECT item_key, ticked_at FROM ai_routine_ticks WHERE project_id = $1", [projectId])).rows.map((x) => [x.item_key, iso(x.ticked_at)!]));
      const states = new Map(routineState(observed, ticks, new Date()).map((s) => [s.key, s]));
      const checks = (await db.query("SELECT id, kind, to_char(checked_on, 'YYYY-MM-DD') AS \"checkedOn\", status, note, created_at AS \"createdAt\" FROM search_console_checks WHERE project_id = $1 ORDER BY checked_on DESC, created_at DESC LIMIT 50", [projectId])).rows;
      return {
        version: ROUTINE_VERSION, infoClass: "observed",
        items: ROUTINE_ITEMS.map((it) => ({ key: it.key, period: it.period, en: it.en, ar: it.ar, href: it.href, auto: it.auto !== null, windowDays: it.windowDays, state: states.get(it.key)!.state, at: states.get(it.key)!.at })),
        checks,
      };
    });
  }

  @Put("ai-routine/ticks/:key")
  @Roles(...WRITE)
  async tick(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("key") key: string, @Body() body: { ticked?: boolean }) {
    const item = ROUTINE_ITEMS.find((i) => i.key === key);
    if (!item) throw new NotFoundException("unknown routine item");
    if (item.auto) throw new BadRequestException("This item is ticked automatically from your data.");
    return this.tx(t, projectId, async (db) => {
      if (body?.ticked === false) await db.query("DELETE FROM ai_routine_ticks WHERE project_id = $1 AND item_key = $2", [projectId, key]);
      else await db.query("INSERT INTO ai_routine_ticks (org_id, project_id, item_key, ticked_by) VALUES ($1,$2,$3,$4) ON CONFLICT (project_id, item_key) DO UPDATE SET ticked_by = EXCLUDED.ticked_by, ticked_at = now()", [t.orgId, projectId, key, userId]);
      return { key, state: body?.ticked === false ? "open" : "marked" };
    });
  }

  @Get("ai/crawlers")
  crawlers(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const rows = (await db.query<{ bot: string; status: string; access: string | null; observed_at: Date }>(
        "SELECT DISTINCT ON (subject_id) subject_id AS bot, status, value->>'access' AS access, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'ai_bot_access' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const access = (r: { status: string; access: string | null }): BotAccess => (r.status !== "ok" || !r.access ? "no_data" : r.access === "blocked" ? "blocked" : "allowed");
      return { ...crawlerVerdict(rows.map((r) => ({ bot: r.bot, access: access(r) }))), checkedAt: rows.length ? iso(rows.reduce((a, b) => (a.observed_at > b.observed_at ? a : b)).observed_at) : null,
        note: "From robots.txt at the last crawl. This shows what the file allows, not what each crawler does." };
    });
  }

  private async clarityInputs(db: Db, projectId: string) {
    const facts = (await db.query<{ facts: BrandFacts }>("SELECT facts FROM brand_facts WHERE project_id = $1 ORDER BY updated_at DESC LIMIT 1", [projectId])).rows[0]?.facts ?? null;
    const answers = (await db.query<{ surface: string; model: string | null; answer_text: string; cited: string[] | null; observed_at: Date }>(
      "SELECT surface, model, answer_text, coalesce(corrected, extraction)->'citedDomains' AS cited, observed_at FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo AND answer_text IS NOT NULL AND observed_at > now() - interval '30 days' ORDER BY observed_at DESC LIMIT 500", [projectId])).rows;
    const list: ClarityAnswer[] = answers.map((a) => ({ surface: a.surface, model: a.model, answerText: a.answer_text, citedDomains: (a.cited ?? []).map(String), observedAt: a.observed_at.toISOString() }));
    return { facts, list };
  }

  @Get("ai/brand-clarity")
  clarity(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const { facts, list } = await this.clarityInputs(db, projectId);
      return { ...brandClarity(facts, list), hasFacts: facts !== null, answersChecked: list.length };
    });
  }

  /** Concepts the brand wants (brand facts services) vs what models link to the brand or to competitors; correction checklist. Generated, no score. */
  @Get("ai/concept-gaps")
  concepts(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, projectId, async (db) => {
      const { facts, list } = await this.clarityInputs(db, projectId);
      const p = (await db.query<{ root_url: string }>("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      const own = p ? new URL(p.root_url).host.replace(/^www./, "") : "";
      const competitors = (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain LIMIT 10", [projectId])).rows.map((r) => r.domain);
      const gaps = conceptGaps(facts?.services ?? [], list, facts?.name ?? "", competitors);
      const corrections = facts ? correctionChecklist({ facts, clarity: brandClarity(facts, list), gaps: gaps.concepts, ownDomain: own }) : [];
      return { ...gaps, hasFacts: facts !== null, answersChecked: list.length, corrections };
    });
  }

  @Get("search-console/checks")
  checks(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("kind") kind?: string) {
    return this.tx(t, projectId, async (db) => (await db.query("SELECT id, kind, to_char(checked_on, 'YYYY-MM-DD') AS \"checkedOn\", status, note, created_at AS \"createdAt\" FROM search_console_checks WHERE project_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY checked_on DESC, created_at DESC LIMIT 200", [projectId, kind ?? null])).rows);
  }

  @Post("search-console/checks")
  @Roles(...WRITE)
  async addCheck(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() b: { kind?: string; checkedOn?: string; status?: string; note?: string }) {
    if (!CHECK_KINDS.includes(b?.kind as never)) throw new BadRequestException("Choose a check type.");
    if (!CHECK_STATUS.includes(b?.status as never)) throw new BadRequestException("Choose a status.");
    if (!b.checkedOn || !/^\d{4}-\d{2}-\d{2}$/.test(b.checkedOn) || Number.isNaN(Date.parse(b.checkedOn)) || b.checkedOn > new Date().toISOString().slice(0, 10)) throw new BadRequestException("Enter the date you checked (not in the future).");
    const note = String(b.note ?? "").trim().slice(0, 500);
    return this.tx(t, projectId, async (db) => {
      const row = (await db.query("INSERT INTO search_console_checks (org_id, project_id, kind, checked_on, status, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, kind, to_char(checked_on, 'YYYY-MM-DD') AS \"checkedOn\", status, note", [t.orgId, projectId, b.kind, b.checkedOn, b.status, note, userId])).rows[0];
      await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,$2,'search_console.check',$3,$4)", [t.orgId, userId, projectId, JSON.stringify({ kind: b.kind, status: b.status })]);
      return row;
    });
  }
}
