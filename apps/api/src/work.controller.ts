import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { priorityScore, PRIORITY_VERSION, type PriorityComponents } from "@ddseo/shared";
import { RULESET_VERSION } from "@ddseo/audit-rules";
import type pg from "pg";
import type { Response } from "express";
import { FilesystemStorage, resolveEvidenceDir, R2Storage, type StorageProvider } from "@ddseo/shared";
import { CRAWL_QUEUE, type CrawlQueue } from "./queue.js";
import { assertWithinLimit } from "./usage.js";
import { failStaleRuns } from "./stale.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

/** Same selection rule as the worker: R2 when configured, else the local evidence dir. */
export function storageFromEnv(env = process.env): StorageProvider {
  const { R2_ACCOUNT_ID: a, R2_ACCESS_KEY_ID: k, R2_SECRET_ACCESS_KEY: s, R2_BUCKET: b } = env;
  return a && k && s && b ? new R2Storage({ endpoint: `https://${a}.r2.cloudflarestorage.com`, accessKeyId: k, secretAccessKey: s, bucket: b }) : new FilesystemStorage(resolveEvidenceDir(env));
}

const WRITE = ["owner", "admin", "analyst"] as const;
const FINDING_STATES = ["open", "in_action", "resolved", "dismissed"];
const SEVERITY_URGENCY: Record<string, number> = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 };
const EFFORT: Record<string, number> = { s: 0.25, m: 0.5, l: 0.75 };

const clamp = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number(v);
  return v === undefined || v === null || !Number.isInteger(n) ? dflt : Math.min(max, Math.max(min, n));
};

@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class WorkController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(CRAWL_QUEUE) private readonly queue: CrawlQueue) {}

  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) {
    return withTenant(t.orgId, fn, this.pool);
  }

  /** RLS scopes this to the caller's org, so a project id from another org is simply "not found". */
  private async requireProject(db: Db, id: string) {
    const { rows } = await db.query("SELECT id FROM projects WHERE id = $1", [id]);
    if (!rows[0]) throw new NotFoundException("project not found");
  }

  private async createRun(t: TenantCtx, projectId: string, maxPages: number, maxDepth: number): Promise<string> {
    maxPages = Math.min(maxPages, (await assertWithinLimit(this.pool, t.orgId, "crawledPagesPerMonth", 1)) + 1);   // remaining monthly pages
    const runId = await this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      return (await db.query<{ id: string }>("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth) VALUES ($1,$2,$3,$4,$5) RETURNING id", [t.orgId, projectId, RULESET_VERSION, maxPages, maxDepth])).rows[0]!.id;
    });
    try {
      await this.queue.enqueue({ orgId: t.orgId, runId });
    } catch {
      await this.tx(t, (db) => db.query("UPDATE crawl_runs SET status = 'failed', finished_at = now() WHERE id = $1", [runId]));
      throw new ServiceUnavailableException("could not enqueue crawl");
    }
    return runId;
  }

  // ---- crawl runs
  @Post("projects/:projectId/crawl-runs")
  @Roles(...WRITE)
  async startCrawl(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { maxPages?: number; maxDepth?: number }) {
    const cap = Number(process.env.CRAWL_MAX_PAGES ?? 2000);
    const id = await this.createRun(t, projectId, clamp(body?.maxPages, 1, cap, 200), clamp(body?.maxDepth, 0, 10, 4));
    return { id, status: "queued" };
  }

  @Get("projects/:projectId/crawl-runs")
  listRuns(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => (await failStaleRuns(db, projectId), await db.query("SELECT id, status, failure_reason, mode, rule_version, max_pages, max_depth, pages_crawled, started_at, finished_at, created_at, report_key IS NOT NULL AS has_report, report_pdf_key IS NOT NULL AS has_pdf FROM crawl_runs WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50", [projectId])).rows);
  }

  /** Frozen report snapshot for a run (HTML always, PDF when rendered). Streams from evidence storage. */
  @Get("crawl-runs/:id/report")
  async report(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Query("format") format: string | undefined, @Res() res: Response) {
    const fmt = format === "pdf" ? "pdf" : "html";
    const row = await this.tx(t, async (db) => (await db.query("SELECT report_key, report_pdf_key FROM crawl_runs WHERE id = $1", [id])).rows[0]);
    const key = fmt === "pdf" ? row?.report_pdf_key : row?.report_key;
    if (!key) throw new NotFoundException("report not available");
    const bytes = await storageFromEnv().get(key);
    if (!bytes) throw new NotFoundException("report not available");
    res.setHeader("content-type", fmt === "pdf" ? "application/pdf" : "text/html; charset=utf-8");
    res.setHeader("content-disposition", `inline; filename="ddseo-report-${id.slice(0, 8)}.${fmt}"`);
    res.setHeader("x-content-type-options", "nosniff");
    if (fmt === "html") res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    res.end(Buffer.from(bytes));
  }

  @Get("crawl-runs/:id")
  async getRun(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const row = await this.tx(t, async (db) => (await failStaleRuns(db), await db.query("SELECT id, project_id, status, failure_reason, mode, rule_version, max_pages, max_depth, pages_crawled, started_at, finished_at, created_at FROM crawl_runs WHERE id = $1", [id])).rows[0]);
    if (!row) throw new NotFoundException();
    return row;
  }

  // ---- findings (read-only: resolution is decided by the worker from re-crawl evidence, never by API callers)
  @Get("projects/:projectId/findings")
  listFindings(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("state") state?: string) {
    if (state !== undefined && !FINDING_STATES.includes(state)) throw new BadRequestException("invalid state");
    return this.tx(t, async (db) => (await db.query(
      `SELECT id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, state, first_seen_run, last_seen_run, evidence->>'title' AS title
       FROM findings WHERE project_id = $1 AND ($2::text IS NULL OR state = $2) ORDER BY array_position(ARRAY['critical','high','medium','low'], severity), affected_count DESC`, [projectId, state ?? null])).rows);
  }

  @Get("findings/:id")
  async getFinding(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      const f = (await db.query("SELECT * FROM findings WHERE id = $1", [id])).rows[0];
      if (!f) throw new NotFoundException();
      const urls = (await db.query("SELECT url, detail FROM finding_urls WHERE finding_id = $1 ORDER BY url LIMIT 500", [id])).rows;
      // Latest passed validation of this finding's actions: observed affected counts before and after the fix (null when not recorded, never 0).
      const v = (await db.query<{ checked_at: string; evidence: { before?: number; after?: number } }>("SELECT v.checked_at, v.evidence FROM validations v JOIN actions a ON a.id = v.action_id WHERE a.finding_id = $1 AND v.passed ORDER BY v.checked_at DESC LIMIT 1", [id])).rows[0];
      const verification = v ? { checkedAt: v.checked_at, before: typeof v.evidence?.before === "number" ? v.evidence.before : null, after: typeof v.evidence?.after === "number" ? v.evidence.after : null } : null;
      return { ...f, urls, verification };
    });
  }

  // ---- actions
  @Post("projects/:projectId/actions")
  @Roles(...WRITE)
  async createAction(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string,
    @Body() body: { title?: string; findingId?: string; effort?: string; dueDate?: string; businessRelevance?: number }) {
    const title = body?.title?.trim();
    if (!title || title.length > 200) throw new BadRequestException("title required (max 200 chars)");
    const effort = body?.effort ?? "m";
    if (!(effort in EFFORT)) throw new BadRequestException("effort must be s, m or l");
    if (body?.dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) throw new BadRequestException("dueDate must be YYYY-MM-DD");
    if (body?.findingId !== undefined && !/^[0-9a-f-]{36}$/i.test(body.findingId)) throw new BadRequestException("invalid findingId");
    const rel = body?.businessRelevance;
    if (rel !== undefined && !(typeof rel === "number" && rel >= 0 && rel <= 1)) throw new BadRequestException("businessRelevance must be 0..1");

    return this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      let severity = "medium", scope = 0.25, confidence = 0.5;
      if (body.findingId) {
        const f = (await db.query("SELECT severity, affected_count, detection_confidence FROM findings WHERE id = $1 AND project_id = $2", [body.findingId, projectId])).rows[0];
        if (!f) throw new NotFoundException("finding not found");
        severity = f.severity;
        scope = Math.min(1, f.affected_count / 100);
        confidence = Number(f.detection_confidence);
      }
      // Business relevance is an owner judgement; when not supplied it is a neutral 0.5 and flagged as defaulted (not measured).
      const components: PriorityComponents = { businessRelevance: rel ?? 0.5, affectedScope: scope, evidenceConfidence: confidence, urgency: SEVERITY_URGENCY[severity] ?? 0.5, effort: EFFORT[effort]! };
      const meta = { version: PRIORITY_VERSION, ...components, defaulted: rel === undefined ? ["businessRelevance"] : [] };
      const row = (await db.query(
        "INSERT INTO actions (org_id, project_id, finding_id, title, due_date, effort, priority_components, priority_score) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, title, technical_status, priority_score",
        [t.orgId, projectId, body.findingId ?? null, title, body.dueDate ?? null, effort, JSON.stringify(meta), priorityScore(components)])).rows[0];
      if (body.findingId) await db.query("UPDATE findings SET state = 'in_action' WHERE id = $1 AND state = 'open'", [body.findingId]);
      return row;
    });
  }

  /** Top 5 open findings that have no action yet, ranked with the same priority formula as actions (business relevance defaulted to neutral). Accepting one = POST actions with its findingId. */
  @Get("projects/:projectId/action-suggestions")
  suggestActions(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      await this.requireProject(db, projectId);
      const rows = (await db.query(
        `SELECT f.id, f.rule_id, f.severity, f.template_key, f.affected_count, f.detection_confidence, f.evidence->>'title' AS title
           FROM findings f WHERE f.project_id = $1 AND f.state = 'open'
            AND NOT EXISTS (SELECT 1 FROM actions a WHERE a.finding_id = f.id AND a.technical_status NOT IN ('verified','done'))`, [projectId])).rows;
      return rows.map((f) => ({
        findingId: f.id, ruleId: f.rule_id, severity: f.severity, affected: f.affected_count, title: f.title ?? f.rule_id,
        score: priorityScore({ businessRelevance: 0.5, affectedScope: Math.min(1, f.affected_count / 100), evidenceConfidence: Number(f.detection_confidence), urgency: SEVERITY_URGENCY[f.severity] ?? 0.5, effort: EFFORT.m! }),
      })).sort((a, b) => b.score - a.score || b.affected - a.affected).slice(0, 5);
    });
  }

  @Get("projects/:projectId/actions")
  listActions(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => (await db.query("SELECT a.id, a.title, a.finding_id, a.owner_user_id, a.due_date, a.effort, a.priority_score, a.technical_status, a.outcome_status, f.severity, f.affected_count FROM actions a LEFT JOIN findings f ON f.id = a.finding_id WHERE a.project_id = $1 ORDER BY coalesce(a.priority_override, a.priority_score) DESC, array_position(ARRAY['critical','high','medium','low'], f.severity), f.affected_count DESC NULLS LAST, a.created_at", [projectId])).rows);
  }

  @Get("actions/:id")
  async getAction(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      const a = (await db.query("SELECT * FROM actions WHERE id = $1", [id])).rows[0];
      if (!a) throw new NotFoundException();
      const validations = (await db.query("SELECT id, crawl_run_id, passed, evidence, checked_at FROM validations WHERE action_id = $1 ORDER BY checked_at DESC", [id])).rows;
      return { ...a, validations };
    });
  }

  @Get("actions/:id/validations")
  async listValidations(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM actions WHERE id = $1", [id])).rows[0]) throw new NotFoundException();
      return (await db.query("SELECT id, crawl_run_id, passed, evidence, checked_at FROM validations WHERE action_id = $1 ORDER BY checked_at DESC", [id])).rows;
    });
  }

  /** Humans may only move work between todo and in_progress; verified/failed are decided by the worker from re-crawl evidence. */
  @Post("actions/:id/status")
  @Roles(...WRITE)
  async setStatus(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { status?: string }) {
    const status = body?.status;
    if (status !== "todo" && status !== "in_progress") throw new BadRequestException("status must be todo or in_progress");
    return this.tx(t, async (db) => {
      const r = await db.query("UPDATE actions SET technical_status = $2 WHERE id = $1 AND technical_status IN ('todo','in_progress','failed_verification') RETURNING id, technical_status", [id, status]);
      if (!r.rows[0]) throw new ConflictException("action not found or not editable");
      return r.rows[0];
    });
  }

  @Post("actions/:id/assign")
  @Roles(...WRITE)
  async assign(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { userId?: string }) {
    const userId = body?.userId;
    if (typeof userId !== "string" || !/^[0-9a-f-]{36}$/i.test(userId)) throw new BadRequestException("userId required");
    return this.tx(t, async (db) => {
      const m = (await db.query("SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2", [t.orgId, userId])).rows[0];
      if (!m || m.role === "client_viewer") throw new BadRequestException("assignee must be an analyst, admin or owner of this organisation");
      const r = await db.query("UPDATE actions SET owner_user_id = $2 WHERE id = $1 RETURNING id, owner_user_id", [id, userId]);
      if (!r.rows[0]) throw new NotFoundException();
      return r.rows[0];
    });
  }

  /** Marks the action awaiting verification and queues a re-crawl; the worker writes the validation from that run's evidence. */
  @Post("actions/:id/request-verification")
  @Roles(...WRITE)
  async requestVerification(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    const { projectId, maxPages, maxDepth, prev } = await this.tx(t, async (db) => {
      const a = (await db.query("SELECT project_id, finding_id, technical_status FROM actions WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!a) throw new NotFoundException();
      if (!a.finding_id) throw new ConflictException("only actions linked to a finding can be verified by re-crawl");
      if (!["todo", "in_progress", "failed_verification"].includes(a.technical_status)) throw new ConflictException(`action is ${a.technical_status}`);
      await db.query("UPDATE actions SET technical_status = 'awaiting_verification' WHERE id = $1", [id]);
      const last = (await db.query("SELECT max_pages, max_depth FROM crawl_runs WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1", [a.project_id])).rows[0];
      return { prev: a.technical_status as string, projectId: a.project_id as string, maxPages: (last?.max_pages ?? 200) as number, maxDepth: (last?.max_depth ?? 4) as number };
    });
    try {
      const runId = await this.createRun(t, projectId, maxPages, maxDepth);
      return { actionId: id, technicalStatus: "awaiting_verification", crawlRunId: runId };
    } catch (e) {
      await this.tx(t, (db) => db.query("UPDATE actions SET technical_status = $2 WHERE id = $1 AND technical_status = 'awaiting_verification'", [id, prev]));
      throw e;
    }
  }
}
