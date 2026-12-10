import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { LOGS_VERSION, analyseLogs, crawlBudget, type BotDay, type Resolver } from "@ddseo/shared";
import dns from "node:dns/promises";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const LOG_RESOLVER = Symbol("LOG_RESOLVER");
export const systemResolver: Resolver = { reverse: (ip) => dns.reverse(ip), forward: async (h) => (await dns.lookup(h, { all: true })).map((a) => a.address) };
const WRITE = ["owner", "admin", "analyst"] as const;

/** Upload an access log: Googlebot/Bingbot claims are verified by DNS, AI-crawler hits are counted as claimed. IPs are dropped after verification; only per-day counts are stored. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class LogsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(LOG_RESOLVER) private readonly resolver: Resolver) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/logs")
  @Roles(...WRITE)
  upload(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown) {
    const text = typeof body === "string" ? body : typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text : null;
    if (!text || !text.trim()) throw new BadRequestException("Upload a text access log (combined format).");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const r = await analyseLogs(text, this.resolver);
      if (r.parsed === 0) throw new BadRequestException("No lines could be read. Use the common combined log format.");
      let stored = 0, duplicate = 0;
      for (const d of r.days) {
        const res = await db.query(
          `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, source_version, status, value)
           SELECT $1,$2,'bot_log_day',$3,'observed','access-log','manual',$4,$5,'ok',$6
            WHERE NOT EXISTS (SELECT 1 FROM observations WHERE project_id = $2 AND subject_type = 'bot_log_day' AND subject_id = $3 AND observed_at = $4)`,
          [t.orgId, projectId, `${d.bot}|${d.verified}`, new Date(`${d.day}T00:00:00Z`), LOGS_VERSION, JSON.stringify({ hits: d.hits, byStatus: d.byStatus, topUrls: d.topUrls })]);
        if (res.rowCount) stored++; else duplicate++;
      }
      return { lines: r.lines, parsed: r.parsed, botHits: r.botHits, daysStored: stored, daysAlreadyStored: duplicate, ipsKept: 0 };
    });
  }

  @Get("projects/:projectId/logs")
  summary(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const rows = (await db.query<{ subject_id: string; observed_at: Date; value: { hits: number; byStatus: Record<string, number>; topUrls: { path: string; hits: number }[] } }>(
        "SELECT subject_id, observed_at, value FROM observations WHERE project_id = $1 AND subject_type = 'bot_log_day' AND status = 'ok' ORDER BY observed_at DESC LIMIT 2000", [projectId])).rows;
      if (!rows.length) return { info_class: "observed", version: LOGS_VERSION, bots: null, crawlBudget: null };
      const days: BotDay[] = rows.map((r) => { const [bot, v] = r.subject_id.split("|"); return { day: r.observed_at.toISOString().slice(0, 10), bot: bot as BotDay["bot"], verified: v === "null" ? null : v === "true", hits: r.value.hits, byStatus: r.value.byStatus, topUrls: r.value.topUrls }; });
      const bots = new Map<string, { bot: string; verified: boolean | null; hits: number; days: Set<string> }>();
      for (const d of days) { const k = `${d.bot}|${d.verified}`; const b = bots.get(k) ?? { bot: d.bot, verified: d.verified, hits: 0, days: new Set<string>() }; b.hits += d.hits; b.days.add(d.day); bots.set(k, b); }
      const run = (await db.query("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
      const known = run ? new Set((await db.query<{ url: string }>("SELECT url FROM crawl_pages WHERE crawl_run_id = $1 LIMIT 20000", [run.id])).rows.map((r) => { try { return new URL(r.url).pathname; } catch { return r.url; } })) : new Set<string>();
      return {
        info_class: "observed", version: LOGS_VERSION,
        bots: [...bots.values()].map((b) => ({ bot: b.bot, status: b.verified === true ? "verified" : b.verified === false ? "claimed_failed_verification" : "claimed_by_user_agent", hits: b.hits, days: b.days.size })).sort((a, b) => b.hits - a.hits),
        crawlBudget: crawlBudget(days, known),
      };
    });
  }
}
