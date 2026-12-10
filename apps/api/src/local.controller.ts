import { BadRequestException, Body, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError, type Db } from "@ddseo/db";
import { GOOGLE_SCOPES, REVIEWS_ENDPOINT, REVIEWS_EST_USD, reviewSummary, type ProviderResult, type ReviewSummary } from "@ddseo/providers";
import { LOCAL_VERSION, ObservationInput, buildGrid, gridSummary, listingChanges, napConsistency, reviewTrend, type BrandFacts, type Listing } from "@ddseo/shared";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { TASK_QUEUE, type TaskQueue } from "./queue.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const REVIEWS = Symbol("REVIEWS");
export type ReviewsFn = ((platform: ReviewSummary["platform"], keyword: string) => Promise<ProviderResult<ReviewSummary>>) | null;
export const reviewsFromEnv = (env = process.env): ReviewsFn => env.DFS_LOGIN && env.DFS_PASSWORD ? (p, k) => reviewSummary({ login: env.DFS_LOGIN!, password: env.DFS_PASSWORD! }, p, { keyword: k }) : null;
const WRITE = ["owner", "admin", "analyst"] as const;
const LABEL: Record<ReviewSummary["platform"], string> = { google: "google (public listing)", trustpilot: "trustpilot" };

/** Local SEO: Business Profile sync, review ratings, reproducible Maps ranking grids, listing consistency and change monitoring. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class LocalController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(TASK_QUEUE) private readonly tasks: TaskQueue, @Inject(REVIEWS) private readonly reviews: ReviewsFn) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private async project(db: Db, id: string) { const p = (await db.query("SELECT name, root_url FROM projects WHERE id = $1", [id])).rows[0]; if (!p) throw new NotFoundException("project not found"); return p as { name: string; root_url: string }; }

  @Post("projects/:projectId/local/gbp-sync")
  @Roles(...WRITE)
  async gbpSync(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { accountId?: string; locationId?: string }) {
    const accountId = body?.accountId?.trim() ?? "";
    if (!/^\d{4,25}$/.test(accountId)) throw new BadRequestException("Enter your Business Profile account number (digits only).");
    const conn = await this.tx(t, async (db) => {
      await this.project(db, projectId);
      if ((await db.query("SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'gbp_listing' AND observed_at > now() - interval '1 hour' LIMIT 1", [projectId])).rows[0]) throw new BadRequestException("The listing was checked a moment ago. Try again in an hour.");
      return (await db.query("SELECT id FROM connectors WHERE project_id = $1 AND provider = 'google' AND status IN ('connected','partial') AND $2 = ANY(scopes) ORDER BY created_at DESC LIMIT 1", [projectId, GOOGLE_SCOPES.business])).rows[0];
    });
    if (!conn) throw new BadRequestException("Connect Google with Business Profile access first. Google must also have approved API access for the DDSEO project.");
    try { await this.tasks.enqueue({ orgId: t.orgId, projectId, kind: "gbp_sync", params: { connectorId: conn.id, accountId, locationId: body?.locationId }, dedupeKey: `gbp:${projectId}:${accountId}:${new Date().toISOString().slice(0, 13)}` }); }
    catch { throw new ServiceUnavailableException("could not queue the sync"); }
    return { status: "queued" };
  }

  /** Rating and review count of your public Google listing and Trustpilot page (provider snapshot, estimate). One refresh a day per platform. */
  @Post("projects/:projectId/local/reviews/refresh")
  @Roles(...WRITE)
  refreshReviews(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { googleKeyword?: string; trustpilotDomain?: string }) {
    if (!this.reviews) throw new HttpException({ code: "dataforseo_not_configured", message: "Review data is not set up yet. It needs DataForSEO access." }, 503);
    const reviews = this.reviews;
    const asks = ([["google", body?.googleKeyword?.trim()], ["trustpilot", body?.trustpilotDomain?.trim()]] as const).filter((x): x is readonly [ReviewSummary["platform"], string] => !!x[1] && x[1].length <= 200);
    if (!asks.length) throw new BadRequestException("Enter your business name and city for Google, or your domain for Trustpilot.");
    return this.tx(t, async (db) => {
      await this.project(db, projectId);
      const out: { platform: string; status: string }[] = [];
      for (const [platform, keyword] of asks) {
        if ((await db.query("SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'review_summary' AND subject_id = $2 AND observed_at > now() - interval '20 hours' LIMIT 1", [projectId, LABEL[platform]])).rows[0]) { out.push({ platform, status: "refreshed_recently" }); continue; }
        let reservation: string;
        try { reservation = await reserveBudget(t.orgId, REVIEWS_EST_USD, { pool: this.pool }); }
        catch (e) { if (e instanceof BudgetExceededError) { out.push({ platform, status: "budget_exceeded" }); continue; } throw e; }
        let r: ProviderResult<ReviewSummary>;
        try { r = await reviews(platform, keyword); } catch (e) { await releaseBudget(t.orgId, reservation, { pool: this.pool }); throw e; }
        if (r.costUsd > 0) await settleBudget(t.orgId, reservation, { provider: "dataforseo", unit: REVIEWS_ENDPOINT, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: this.pool }); else await releaseBudget(t.orgId, reservation, { pool: this.pool });
        const o = ObservationInput.parse({ projectId, infoClass: "estimated", source: "dataforseo", method: "provider_labs", methodology: r.methodology, sourceVersion: r.chargeRef, observedAt: r.observedAt, subjectType: "review_summary", subjectId: LABEL[platform], status: r.status, value: r.status === "ok" && r.data ? { platform: LABEL[platform], rating: r.data.rating, count: r.data.count } : null });
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, source_version, status, value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)", [t.orgId, projectId, o.subjectType, o.subjectId, o.infoClass, o.source, o.method, o.methodology, o.observedAt, o.sourceVersion, o.status, o.value === null ? null : JSON.stringify(o.value)]);
        out.push({ platform, status: r.status });
      }
      return { results: out };
    });
  }

  /** Starts a ranking grid (n x n points around a centre). Max 49 points, 3 runs a day. Runs in the worker. */
  @Post("projects/:projectId/local/grids")
  @Roles(...WRITE)
  async grid(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() b: { keyword?: string; lat?: number; lng?: number; size?: number; spacingKm?: number; businessName?: string; domain?: string }) {
    const keyword = b?.keyword?.trim();
    if (!keyword || keyword.length > 120) throw new BadRequestException("Enter the search to check, for example “dentist”.");
    let points: number;
    try { points = buildGrid({ lat: Number(b.lat), lng: Number(b.lng) }, Number(b.size ?? 5), Number(b.spacingKm ?? 2)).length; } catch (e) { throw new BadRequestException(`${(e as Error).message}. Use an odd grid size (3 to 7), spacing 0.2–50 km, and valid coordinates.`); }
    if (points > 49) throw new BadRequestException("A grid can have at most 49 points (7 by 7).");
    const runId = randomUUID();
    const name = await this.tx(t, async (db) => {
      const p = await this.project(db, projectId);
      if ((await db.query("SELECT count(*)::int n FROM observations WHERE project_id = $1 AND subject_type = 'local_grid_run' AND observed_at > now() - interval '24 hours'", [projectId])).rows[0].n >= 3) throw new HttpException({ code: "rate_limited", message: "You have used today's 3 ranking grids. Try again tomorrow." }, 429);
      return b.businessName?.trim() || ((await db.query("SELECT facts->>'name' AS n FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.n as string | undefined) || p.name;
    });
    try { await this.tasks.enqueue({ orgId: t.orgId, projectId, kind: "local_grid", params: { runId, keyword, lat: Number(b.lat), lng: Number(b.lng), size: Number(b.size ?? 5), spacingKm: Number(b.spacingKm ?? 2), businessName: name, domain: b.domain?.trim() || null }, dedupeKey: `grid:${runId}` }); }
    catch { throw new ServiceUnavailableException("could not queue the grid"); }
    return { status: "queued", runId, points };
  }

  @Get("projects/:projectId/local")
  get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      await this.project(db, projectId);
      const snaps = (await db.query<{ value: Listing & { locationId: string } }>("SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gbp_listing' AND status = 'ok' ORDER BY observed_at DESC LIMIT 2", [projectId])).rows.map((r) => r.value);
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as BrandFacts | undefined;
      const reviews = (await db.query<{ value: { platform: string; rating: number | null; count: number | null }; observed_at: Date }>("SELECT value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'review_summary' AND status = 'ok' ORDER BY observed_at", [projectId])).rows;
      const runs = (await db.query<{ subject_id: string; value: { keyword: string; center: { lat: number; lng: number }; size: number; spacingKm: number; businessName: string }; observed_at: Date }>("SELECT subject_id, value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'local_grid_run' AND status = 'ok' ORDER BY observed_at DESC LIMIT 5", [projectId])).rows;
      const grids = [];
      for (const r of runs) {
        const pts = (await db.query<{ subject_id: string; status: string; value: { rank: number | null } | null }>("SELECT subject_id, status, value FROM observations WHERE project_id = $1 AND subject_type = 'local_grid_point' AND subject_id LIKE $2", [projectId, `${r.subject_id}:%`])).rows;
        const layout = buildGrid(r.value.center, r.value.size, r.value.spacingKm);
        const byId = new Map(pts.map((p) => [p.subject_id.split(":")[1]!, p]));
        const cells = layout.map((g) => { const p = byId.get(g.id); return { ...g, state: !p ? "pending" : p.status === "ok" ? "measured" : "unknown", rank: p?.status === "ok" ? p.value?.rank ?? null : null }; });
        grids.push({ runId: r.subject_id, observedAt: r.observed_at, ...r.value, summary: gridSummary(layout.map((g) => { const p = byId.get(g.id); return { id: g.id, rank: p?.status === "ok" ? p.value?.rank ?? null : null, status: p ? (p.status === "ok" ? "ok" as const : "failed" as const) : "unavailable" as const }; })), cells });
      }
      return {
        info_class: "connected", version: LOCAL_VERSION, reviewsAvailable: this.reviews !== null,
        listing: snaps[0] ? { current: snaps[0], changes: listingChanges(snaps[1] ?? null, snaps[0]), consistency: facts ? napConsistency(facts, snaps[0]) : null } : null,
        reviews: reviews.length ? reviewTrend(reviews.map((r) => ({ platform: r.value.platform, rating: r.value.rating, count: r.value.count, at: r.observed_at.toISOString() }))) : null,
        grids: grids.length ? grids : null,
      };
    });
  }
}
