import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Optional, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { guardedPost } from "@ddseo/crawler";
import { BOARD_COLUMNS, boardCsv, boardWebhookPayload, columnOf, moveRule, signWebhook, type BoardCardRow, type BoardColumn, type BoardFormat } from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { decryptUrl } from "./events.js";
import { P2_DEPS, type P2Deps } from "./p2deps.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type CardRow = { id: string; title: string; technical_status: string; finding_id: string | null; due_date: Date | null; owner_user_id: string | null; email: string | null; severity: string | null; priority_score: number; notes: string | null; comments: number; affected_count: number | null };

/** Kanban over the existing actions: To do / In progress / Verify / Done, due dates, comments, assignee, export to CSV (CSV, Trello, Asana, Jira layouts) or a webhook. Verification rules stay with the re-crawl. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class BoardController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(P2_DEPS) private readonly deps: P2Deps = {}) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private async cards(db: Db, projectId: string): Promise<CardRow[]> {
    return (await db.query<CardRow>(
      `SELECT a.id, a.title, a.technical_status, a.finding_id, a.due_date, a.owner_user_id, u.email, f.severity, a.priority_score, a.notes, f.affected_count,
              (SELECT count(*)::int FROM action_comments c WHERE c.action_id = a.id) AS comments
         FROM actions a LEFT JOIN findings f ON f.id = a.finding_id LEFT JOIN users u ON u.id = a.owner_user_id WHERE a.project_id = $1
        ORDER BY coalesce(a.priority_override, a.priority_score) DESC, a.created_at`, [projectId])).rows;
  }
  private shape(r: CardRow) {
    return { id: r.id, title: r.title, status: r.technical_status, column: columnOf(r.technical_status), hasFinding: !!r.finding_id, findingId: r.finding_id, dueDate: r.due_date ? r.due_date.toISOString().slice(0, 10) : null, assigneeId: r.owner_user_id, assignee: r.email, severity: r.severity, priority: r.priority_score, notes: r.notes, comments: r.comments, overdue: !!r.due_date && r.due_date < new Date(new Date().toISOString().slice(0, 10)) && columnOf(r.technical_status) !== "done" };
  }

  @Get("projects/:projectId/board")
  async board(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const cards = (await this.cards(db, projectId)).map((r) => this.shape(r));
      const members = (await db.query<{ user_id: string; email: string; role: string }>("SELECT m.user_id, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND m.role <> 'client_viewer' ORDER BY u.email", [t.orgId])).rows.map((m) => ({ userId: m.user_id, email: m.email }));
      return { columns: Object.fromEntries(BOARD_COLUMNS.map((c) => [c, cards.filter((x) => x.column === c)])) as Record<BoardColumn, ReturnType<BoardController["shape"]>[]>, members };
    });
  }

  @Post("projects/:projectId/board/cards")
  @Roles(...WRITE)
  @HttpCode(201)
  async create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { title?: string; dueDate?: string; assigneeId?: string; notes?: string; priority?: number }) {
    const title = body?.title?.trim();
    if (!title || title.length > 200) throw new BadRequestException("title required (max 200 chars)");
    if (body?.dueDate !== undefined && body.dueDate !== null && !DATE.test(body.dueDate)) throw new BadRequestException("dueDate must be YYYY-MM-DD");
    const priority = typeof body?.priority === "number" && body.priority >= 0 && body.priority <= 100 ? Math.round(body.priority) : 50;
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL", [projectId])).rows[0]) throw new NotFoundException("project not found");
      if (body?.assigneeId) await this.assertAssignee(db, t, body.assigneeId);
      const r = (await db.query<{ id: string }>("INSERT INTO actions (org_id, project_id, title, due_date, owner_user_id, notes, priority_components, priority_score) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [t.orgId, projectId, title, body?.dueDate ?? null, body?.assigneeId ?? null, body?.notes?.slice(0, 2000) ?? null, JSON.stringify({ manual: true }), priority])).rows[0]!;
      return { id: r.id };
    });
  }

  private async assertAssignee(db: Db, t: TenantCtx, userId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new BadRequestException("invalid assignee");
    const m = (await db.query<{ role: string }>("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [t.orgId, userId])).rows[0];
    if (!m || m.role === "client_viewer") throw new BadRequestException("The assignee must be an analyst, admin or owner of this workspace.");
  }

  @Patch("board/cards/:id")
  @Roles(...WRITE)
  async update(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { title?: string; dueDate?: string | null; assigneeId?: string | null; notes?: string | null }) {
    if (body?.title !== undefined && (typeof body.title !== "string" || !body.title.trim() || body.title.length > 200)) throw new BadRequestException("title required (max 200 chars)");
    if (body?.dueDate && !DATE.test(body.dueDate)) throw new BadRequestException("dueDate must be YYYY-MM-DD");
    return this.tx(t, async (db) => {
      if (body?.assigneeId) await this.assertAssignee(db, t, body.assigneeId);
      const set: string[] = [], vals: unknown[] = [id];
      const add = (col: string, v: unknown) => { vals.push(v); set.push(`${col} = $${vals.length}`); };
      if (body?.title !== undefined) add("title", body.title.trim());
      if (body?.dueDate !== undefined) add("due_date", body.dueDate);
      if (body?.assigneeId !== undefined) add("owner_user_id", body.assigneeId);
      if (body?.notes !== undefined) add("notes", body.notes ? String(body.notes).slice(0, 2000) : null);
      if (!set.length) throw new BadRequestException("nothing to change");
      const r = (await db.query(`UPDATE actions SET ${set.join(", ")} WHERE id = $1 RETURNING id`, vals)).rows[0];
      if (!r) throw new NotFoundException("card not found");
      return { id };
    });
  }

  @Post("board/cards/:id/move")
  @Roles(...WRITE)
  @HttpCode(200)
  async move(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { column?: string }) {
    const to = body?.column as BoardColumn;
    if (!BOARD_COLUMNS.includes(to)) throw new BadRequestException(`column must be one of ${BOARD_COLUMNS.join(", ")}`);
    return this.tx(t, async (db) => {
      const a = (await db.query<{ technical_status: string; finding_id: string | null }>("SELECT technical_status, finding_id FROM actions WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!a) throw new NotFoundException("card not found");
      const r = moveRule({ status: a.technical_status, hasFinding: !!a.finding_id }, to);
      if (!r.allowed) throw new BadRequestException({ statusCode: 400, code: "move_not_allowed", message: r.reason.en, messageAr: r.reason.ar, needsVerification: to === "verify" || to === "done" ? !!a.finding_id : false });
      await db.query("UPDATE actions SET technical_status = $2, done_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END WHERE id = $1", [id, r.status]);
      return { id, status: r.status, column: columnOf(r.status) };
    });
  }

  @Get("board/cards/:id/comments")
  async comments(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM actions WHERE id = $1", [id])).rows[0]) throw new NotFoundException("card not found");
      return (await db.query("SELECT c.id, c.body, c.created_at, u.email, c.user_id FROM action_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.action_id = $1 ORDER BY c.created_at", [id])).rows.map((r) => ({ id: r.id, body: r.body, createdAt: r.created_at, author: r.email ?? null, mine: r.user_id === t.userId }));
    });
  }

  @Post("board/cards/:id/comments")
  @Roles(...WRITE)
  @HttpCode(201)
  async comment(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { body?: string }) {
    const text = body?.body?.trim();
    if (!text || text.length > 2000) throw new BadRequestException("comment required (max 2000 chars)");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM actions WHERE id = $1", [id])).rows[0]) throw new NotFoundException("card not found");
      const r = (await db.query<{ id: string }>("INSERT INTO action_comments (org_id, action_id, user_id, body) VALUES ($1,$2,$3,$4) RETURNING id", [t.orgId, id, t.userId, text])).rows[0]!;
      return { id: r.id };
    });
  }

  private async exportCards(t: TenantCtx, projectId: string): Promise<BoardCardRow[]> {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await this.cards(db, projectId)).map((r) => ({ id: r.id, title: r.title, status: r.technical_status, dueDate: r.due_date ? r.due_date.toISOString().slice(0, 10) : null, assignee: r.email, severity: r.severity, priority: r.priority_score, notes: r.notes }));
    });
  }

  /** CSV in the layout of the chosen tool: csv (neutral), trello, asana or jira. */
  @Get("projects/:projectId/board/export")
  async export(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res() res: Response) {
    const f = (["csv", "trello", "asana", "jira"].includes(format ?? "") ? format : "csv") as BoardFormat;
    const cards = await this.exportCards(t, projectId);
    res.setHeader("content-type", "text/csv; charset=utf-8"); res.setHeader("content-disposition", `attachment; filename="ddseo-actions-${f}.csv"`);
    res.end("﻿" + (cards.length ? boardCsv(cards, f) : ""));
  }

  /** Sends the board as JSON to one of the workspace's outgoing webhooks (for a Zapier / Make scenario that creates the cards in Trello, Asana or Jira). */
  @Post("projects/:projectId/board/send")
  @Roles("owner", "admin")
  @HttpCode(200)
  async send(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { endpointId?: string; format?: string }) {
    const f = body?.format as Exclude<BoardFormat, "csv">;
    if (!["trello", "asana", "jira"].includes(f)) throw new BadRequestException("format must be trello, asana or jira");
    if (typeof body?.endpointId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.endpointId)) throw new BadRequestException("endpointId required");
    const ep = await this.tx(t, async (db) => (await db.query<{ kind: string; url_enc: Buffer; secret_enc: Buffer | null; active: boolean }>("SELECT kind, url_enc, secret_enc, active FROM integration_endpoints WHERE id = $1", [body.endpointId])).rows[0]);
    if (!ep || ep.kind !== "webhook") throw new NotFoundException("Choose one of your outgoing webhooks.");
    const cards = await this.exportCards(t, projectId);
    const payload = JSON.stringify({ event: "board.export", format: f, createdAt: new Date().toISOString(), items: boardWebhookPayload(cards, f) });
    const ts = String(Math.floor(Date.now() / 1000)), secret = ep.secret_enc ? decryptUrl(ep.secret_enc) : null;
    const r = await (this.deps.post ?? ((u: string, b: string, o: { headers?: Record<string, string>; guard?: import("@ddseo/crawler").GuardOptions; allowHttp?: boolean }) => guardedPost(u, b, o)))(decryptUrl(ep.url_enc), payload, { headers: { "x-ddseo-event": "board.export", "x-ddseo-timestamp": ts, ...(secret ? { "x-ddseo-signature": `sha256=${signWebhook(secret, ts, payload)}` } : {}) }, guard: this.deps.guard, allowHttp: this.deps.allowHttp });
    return { ok: r.ok, status: r.status, sent: cards.length, error: r.error ?? null };
  }
}
