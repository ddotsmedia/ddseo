import { BadRequestException, Controller, Get, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError, type Db } from "@ddseo/db";
import { MENTIONS_ENDPOINT, MENTIONS_EST_USD, brandMentions, type Mention, type ProviderResult } from "@ddseo/providers";
import { ObservationInput, REPUTATION_VERSION, checkAnswerAgainstFacts, negativeTrend, reviewTrend, type BrandFacts } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const MENTIONS = Symbol("MENTIONS");
export type MentionsFn = ((brand: string, ownDomain: string) => Promise<ProviderResult<Mention[]>>) | null;
export const mentionsFromEnv = (env = process.env): MentionsFn => env.DFS_LOGIN && env.DFS_PASSWORD ? (b, d) => brandMentions({ login: env.DFS_LOGIN!, password: env.DFS_PASSWORD! }, b, d) : null;
const WRITE = ["owner", "admin", "analyst"] as const;
const bare = (u: string) => new URL(u.includes("://") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();

/** Unlinked brand mentions + sentiment (estimated) and the reputation view. "Unlinked" = the mentioning site is not in your latest backlink snapshot; with no snapshot it is unknown, not unlinked. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class MentionsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(MENTIONS) private readonly fetchMentions: MentionsFn) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Post("projects/:projectId/mentions/refresh")
  @Roles(...WRITE)
  refresh(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    if (!this.fetchMentions) throw new HttpException({ code: "dataforseo_not_configured", message: "Brand mention data is not set up yet. It needs DataForSEO access." }, 503);
    const fetchMentions = this.fetchMentions;
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT name, root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const own = bare(p.root_url);
      if ((await db.query("SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'mention_batch' AND observed_at > now() - interval '20 hours' LIMIT 1", [projectId])).rows[0]) throw new BadRequestException("Mentions were refreshed recently. They change slowly, so try again tomorrow.");
      const brand = ((await db.query("SELECT facts->>'name' AS n FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.n as string | undefined) ?? p.name;
      const linked = (await db.query<{ value: { domains: { domain: string }[] } }>("SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'backlink_snapshot' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT 1", [projectId, own])).rows[0];
      const linkedSet = linked ? new Set(linked.value.domains.map((d) => d.domain)) : null;
      let reservation: string;
      try { reservation = await reserveBudget(t.orgId, MENTIONS_EST_USD, { pool: this.pool }); }
      catch (e) { if (e instanceof BudgetExceededError) throw new HttpException({ code: "budget_exceeded", message: "This workspace's monthly provider budget is used up." }, 429); throw e; }
      let r: ProviderResult<Mention[]>;
      try { r = await fetchMentions(brand, own); } catch (e) { await releaseBudget(t.orgId, reservation, { pool: this.pool }); throw e; }
      if (r.costUsd > 0) await settleBudget(t.orgId, reservation, { provider: "dataforseo", unit: MENTIONS_ENDPOINT, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: this.pool }); else await releaseBudget(t.orgId, reservation, { pool: this.pool });
      const base = { projectId, infoClass: "estimated" as const, source: "dataforseo", method: "provider_labs" as const, methodology: r.methodology, sourceVersion: r.chargeRef, observedAt: r.observedAt };
      const rows = r.status === "ok" && r.data
        ? r.data.map((m) => ({ ...base, subjectType: "unlinked_mention", subjectId: m.url, status: "ok" as const, value: { url: m.url, domain: m.domain, title: m.title, sentiment: m.sentiment, linked: linkedSet ? linkedSet.has(m.domain) : null } }))
        : [];
      for (const raw of [...rows, { ...base, subjectType: "mention_batch", subjectId: "batch", status: r.status, value: r.status === "ok" ? { mentions: rows.length } : null }]) {
        const o = ObservationInput.parse(raw);
        await db.query("INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, source_version, status, value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)", [t.orgId, projectId, o.subjectType, o.subjectId, o.infoClass, o.source, o.method, o.methodology, o.observedAt, o.sourceVersion, o.status, o.value === null ? null : JSON.stringify(o.value)]);
      }
      return { status: r.status, stored: rows.length };
    });
  }

  @Get("projects/:projectId/mentions")
  list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const rows = (await db.query<{ value: Mention & { linked: boolean | null } }>("SELECT DISTINCT ON (subject_id) value FROM observations WHERE project_id = $1 AND subject_type = 'unlinked_mention' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows.map((r) => r.value);
      const sent: Record<string, number> = {};
      for (const m of rows) sent[m.sentiment ?? "unknown"] = (sent[m.sentiment ?? "unknown"] ?? 0) + 1;
      return { info_class: "estimated", available: this.fetchMentions !== null, mentions: rows.length ? { total: rows.length, unlinked: rows.filter((m) => m.linked === false).length, linkStatusUnknown: rows.filter((m) => m.linked === null).length, sentiment: sent, items: rows.filter((m) => m.linked !== true).slice(0, 100) } : null };
    });
  }

  /** Reviews, mention sentiment and AI brand-accuracy flags together. The negative-share alert compares with the brand's own earlier history. */
  @Get("projects/:projectId/reputation")
  reputation(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const samples = (await db.query<{ at: Date; s: "positive" | "neutral" | "negative" | null }>("SELECT DISTINCT ON (subject_id) observed_at AS at, value->>'sentiment' AS s FROM observations WHERE project_id = $1 AND subject_type = 'unlinked_mention' AND status = 'ok' ORDER BY subject_id, observed_at", [projectId])).rows;
      const reviews = (await db.query<{ value: { platform: string; rating: number | null; count: number | null }; observed_at: Date }>("SELECT value, observed_at FROM observations WHERE project_id = $1 AND subject_type = 'review_summary' AND status = 'ok' ORDER BY observed_at", [projectId])).rows;
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as BrandFacts | undefined;
      const answers = facts ? (await db.query<{ text: string }>("SELECT answer_text AS text FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND answer_text IS NOT NULL AND observed_at > now() - interval '60 days'", [projectId])).rows : [];
      return {
        version: REPUTATION_VERSION,
        mentionSentiment: { info_class: "estimated", ...(samples.length ? negativeTrend(samples.map((x) => ({ at: x.at.toISOString(), sentiment: x.s }))) : { recent: 0, earlier: 0, recentShare: null, baselineShare: null, alert: false }) },
        reviews: reviews.length ? { info_class: "observed", platforms: reviewTrend(reviews.map((r) => ({ platform: r.value.platform, rating: r.value.rating, count: r.value.count, at: r.observed_at.toISOString() }))) } : null,
        brandAccuracy: facts ? { info_class: "generated", flags: answers.reduce((a, r) => a + checkAnswerAgainstFacts(r.text, facts).length, 0), answersChecked: answers.length } : null,
      };
    });
  }
}
