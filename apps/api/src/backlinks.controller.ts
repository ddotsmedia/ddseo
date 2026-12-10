import { BadRequestException, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError, type Db } from "@ddseo/db";
import { BACKLINKS_ENDPOINT, BACKLINKS_EST_USD, backlinksProfile, type BacklinkProfile, type ProviderResult } from "@ddseo/providers";
import { BACKLINKS_VERSION, ObservationInput, anchorDistribution, dependencyRisk, linkDiff, linkGap, summariseDomains, classifyRefDomain } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const BACKLINKS = Symbol("BACKLINKS");
/** Injected so tests never reach the provider; null = no DataForSEO credentials. */
export type BacklinksFn = ((domain: string) => Promise<ProviderResult<BacklinkProfile>>) | null;
export const backlinksFromEnv = (env = process.env): BacklinksFn => env.DFS_LOGIN && env.DFS_PASSWORD ? (d) => backlinksProfile({ login: env.DFS_LOGIN!, password: env.DFS_PASSWORD! }, d) : null;

const WRITE = ["owner", "admin", "analyst"] as const;
const bare = (u: string) => new URL(u.includes("://") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();

/** Backlinks (estimated class): snapshot per target per refresh; new/lost, link kinds, anchors, competitor gap and a dependency-risk note are computed on read. Raw provider rows are display-only and capped. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class BacklinksController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(BACKLINKS) private readonly fetchProfile: BacklinksFn) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  private snapshots(db: Db, projectId: string, target: string, n: number) {
    return db.query<{ value: BacklinkProfile; observed_at: Date }>("SELECT value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT $3", [projectId, target, n]).then((r) => r.rows);
  }

  @Post("projects/:projectId/backlinks/refresh")
  @Roles(...WRITE)
  refresh(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    if (!this.fetchProfile) throw new HttpException({ code: "dataforseo_not_configured", message: "Backlink data is not set up yet. It needs DataForSEO access." }, 503);
    const fetchProfile = this.fetchProfile;
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(p.root_url);
      const recent = (await db.query("SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot' AND subject_id = $2 AND observed_at > now() - interval '20 hours' LIMIT 1", [projectId, own])).rows[0];
      if (recent) throw new BadRequestException("Backlinks were refreshed recently. They change slowly, so try again tomorrow.");
      const competitors = (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain LIMIT 3", [projectId])).rows.map((r) => bare(r.domain));
      const out: { target: string; status: string }[] = [];
      for (const target of [own, ...competitors]) {
        let reservation: string;
        try { reservation = await reserveBudget(t.orgId, BACKLINKS_EST_USD, { pool: this.pool }); }
        catch (e) { if (e instanceof BudgetExceededError) { out.push({ target, status: "budget_exceeded" }); break; } throw e; }
        let r: ProviderResult<BacklinkProfile>;
        try { r = await fetchProfile(target); } catch (e) { await releaseBudget(t.orgId, reservation, { pool: this.pool }); throw e; }
        if (r.costUsd > 0) await settleBudget(t.orgId, reservation, { provider: "dataforseo", unit: BACKLINKS_ENDPOINT, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: this.pool });
        else await releaseBudget(t.orgId, reservation, { pool: this.pool });
        const o = ObservationInput.parse({ projectId, infoClass: "estimated", source: "dataforseo", method: "provider_labs", methodology: r.methodology, sourceVersion: r.chargeRef, observedAt: r.observedAt, subjectType: "backlink_snapshot", subjectId: target, status: r.status, value: r.status === "ok" ? r.data : null });
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, source_version, status, value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
          [t.orgId, projectId, o.subjectType, o.subjectId, o.infoClass, o.source, o.method, o.methodology, o.observedAt, o.sourceVersion, o.status, o.value === null ? null : JSON.stringify(o.value)]);
        out.push({ target, status: r.status });
      }
      return { targets: out };
    });
  }

  @Get("projects/:projectId/backlinks")
  get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT name, root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(p.root_url);
      const [cur, prev] = await this.snapshots(db, projectId, own, 2);
      const meta = { info_class: "estimated", version: BACKLINKS_VERSION, source: "DataForSEO Backlinks index (incomplete)", available: this.fetchProfile !== null };
      if (!cur) return { ...meta, snapshot: null };
      const competitors = (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain LIMIT 3", [projectId])).rows.map((r) => bare(r.domain));
      const compSets: Record<string, string[]> = {};
      for (const c of competitors) { const [s] = await this.snapshots(db, projectId, c, 1); if (s) compSets[c] = s.value.domains.map((d) => d.domain); }
      const keywords = (await db.query<{ text: string }>("SELECT DISTINCT k.text FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 LIMIT 100", [projectId])).rows.map((r) => r.text);
      const brandTokens = [p.name, own.split(".")[0]!].filter(Boolean);
      const domains = cur.value.domains;
      return {
        ...meta, snapshot: { observedAt: cur.observed_at, previousAt: prev?.observed_at ?? null },
        summary: summariseDomains(domains),
        changes: prev ? linkDiff(prev.value.domains.map((d) => d.domain), domains.map((d) => d.domain)) : null,
        anchors: anchorDistribution(cur.value.links, brandTokens, keywords),
        gap: Object.keys(compSets).length ? { competitorsCompared: Object.keys(compSets), domains: linkGap(domains.map((d) => d.domain), compSets).slice(0, 100) } : null,
        risk: dependencyRisk(domains),
        topDomains: domains.slice(0, 50).map((d) => ({ domain: d.domain, backlinks: d.backlinks, rank: d.rank, kind: classifyRefDomain(d).kind })),
      };
    });
  }
}
