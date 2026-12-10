import { BadRequestException, Controller, Get, Inject, Query, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import { guardedFetch, parseHtml, type GuardOptions } from "@ddseo/crawler";
import { CONTENT_VERSION, coverageMatrix, clusterBySerpOverlap, contentInventory, ctaIntentMatch, inlinkCounts, internalLinkQueue, offSitePresence, profileConsistency, topicCoverage, type BrandFacts } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

export const PROFILE_GUARD = Symbol("PROFILE_GUARD");
export interface ProfileDeps { guard?: GuardOptions; fetchText?: (url: string) => Promise<string | null>; fetchHtml?: (url: string) => Promise<string | null> }
const WRITE = ["owner", "admin", "analyst"] as const;
const hostOf = (u: string) => new URL(u).hostname.replace(/^www\./, "").toLowerCase();

/** Content intelligence, link suggestions and off-site presence from stored data. Suggest-only: nothing here changes a site. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class IntelController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(PROFILE_GUARD) private readonly deps: ProfileDeps) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }

  @Get("projects/:projectId/content-intel")
  contentIntel(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const run = (await db.query("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
      const meta = { info_class: "observed", version: CONTENT_VERSION };
      if (!run) return { ...meta, inventory: null, linkQueue: null, topicCoverage: null, ctaIntent: null };
      const pages = (await db.query<{ url: string; title: string | null; h1: string[]; outlinks: string[]; sig: Record<string, any> | null }>(
        "SELECT url, title, h1, outlinks, page_signals AS sig FROM crawl_pages WHERE crawl_run_id = $1 AND fetch_status = 'ok' AND coalesce(content_type, 'text/html') LIKE 'text/html%' LIMIT 5000", [run.id])).rows;
      const inl = inlinkCounts(pages.map((x) => ({ url: x.url, outlinks: x.outlinks })));
      const inventory = contentInventory(pages.map((x) => ({ url: x.url, wordCount: Number(x.sig?.wordCount ?? 0), timeDatetime: x.sig?.timeDatetime ?? null, tables: Number(x.sig?.tables ?? 0), authorSignal: !!x.sig?.authorSignal, title: x.title })), inl);

      const ranks = (await db.query<{ kw: string; value: { rank: number | null; url: string | null; items?: { type: string; url: string; title?: string; rank: number }[] } }>(
        "SELECT DISTINCT ON (subject_id) subject_id AS kw, value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const qp = (await db.query<{ value: { query: string; page: string; impressions: number } }>(
        "SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok')", [projectId])).rows.map((r) => r.value);
      const best = new Map<string, { page: string; impressions: number }>();
      for (const r of qp) if (!best.has(r.query) || r.impressions > best.get(r.query)!.impressions) best.set(r.query, { page: r.page, impressions: r.impressions });
      const target = (kw: string, fallback: string | null) => best.get(kw)?.page ?? fallback;
      const byUrl = new Map(pages.map((x) => [x.url, x]));

      const clusters = clusterBySerpOverlap(ranks.map((r) => ({ keyword: r.kw, urls: (r.value.items ?? []).filter((i) => i.type === "organic").map((i) => i.url) })));
      const out = new Map(pages.map((x) => [x.url, new Set(x.outlinks)]));
      const linkQueue = clusters.length ? internalLinkQueue(clusters.map((c) => ({ keywords: c.keywords, urls: c.keywords.map((k) => target(k, ranks.find((r) => r.kw === k)?.value.url ?? null)).filter((u): u is string => !!u) })), out) : [];

      const coverage = ranks.flatMap((r) => {
        const own = target(r.kw, r.value.url), pg = own ? byUrl.get(own) : undefined, titles = (r.value.items ?? []).filter((i) => i.type === "organic" && i.title).map((i) => i.title!);
        if (!pg || titles.length < 3) return [];
        return [{ keyword: r.kw, page: own, ...topicCoverage(r.kw, titles, `${pg.title ?? ""} ${pg.h1.join(" ")}`) }];
      }).filter((c) => c.terms.length > 0);

      const queriesByPage = new Map<string, { query: string; impressions: number }[]>();
      for (const r of qp) queriesByPage.set(r.page, [...(queriesByPage.get(r.page) ?? []), { query: r.query, impressions: r.impressions }]);
      const cta = ctaIntentMatch([...queriesByPage].flatMap(([page, queries]) => { const x = byUrl.get(page); return x ? [{ page, queries, ctaCount: Number(x.sig?.ctaCount ?? 0), formCount: Number(x.sig?.formCount ?? 0), contactLink: !!x.sig?.policyLinks?.contact }] : []; }));
      return { ...meta, inventory, linkQueue: ranks.length ? linkQueue : null, topicCoverage: coverage.length ? coverage : null, ctaIntent: qp.length ? cta : null };
    });
  }

  /** Where AI answers and SERPs cite platforms that your brand has no profile on (observed citations only), plus YouTube presence. */
  @Get("projects/:projectId/presence")
  presence(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as (BrandFacts & { sameAs?: string[] }) | undefined;
      const cited = (await db.query<{ d: string[] }>("SELECT coalesce(coalesce(corrected, extraction)->'citedDomains', '[]'::jsonb) AS d FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at > now() - interval '90 days'", [projectId])).rows.map((r) => r.d);
      const serps = (await db.query<{ items: { type: string; domain?: string }[] | null }>("SELECT DISTINCT ON (subject_id) value->'items' AS items FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC", [projectId])).rows;
      const serpDomains = serps.flatMap((s) => (s.items ?? []).filter((i) => i.type === "organic" && i.domain).map((i) => i.domain!));
      const none = cited.length === 0 && serpDomains.length === 0;
      return { info_class: "observed", version: CONTENT_VERSION, evidence: { answers: cited.length, serps: serps.length }, ...(none ? { platforms: null, missing: null, youtube: null } : offSitePresence({ citedDomains: cited, serpDomains, sameAs: facts?.sameAs ?? [], ownHost: hostOf(p.root_url) })), sameAsKnown: !!facts };
    });
  }

  /** Headings of your page and up to 3 top-ranking competitor pages for one keyword (SSRF-guarded fetches, from the stored top results), as a covered / not-covered matrix. No AI involved. */
  @Get("projects/:projectId/coverage-matrix")
  coverage(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("keyword") keyword?: string) {
    const kw = keyword?.trim();
    if (!kw || kw.length > 200) throw new BadRequestException("keyword required");
    return this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const row = (await db.query<{ value: { url: string | null; items?: { type: string; rank: number; url: string; domain?: string }[] } }>("SELECT value FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND subject_id = $2 AND status = 'ok' ORDER BY observed_at DESC LIMIT 1", [projectId, kw])).rows[0];
      const own = hostOf(p.root_url);
      const comps = (row?.value.items ?? []).filter((i) => i.type === "organic" && i.rank <= 10 && hostOf(i.url) !== own).slice(0, 3).map((i) => i.url);
      if (!row || !comps.length) return { info_class: "observed", matrix: null, note: "No stored search results for this keyword yet. Run rank tracking first." };
      const urls = [...(row.value.url ? [row.value.url] : []), ...comps];
      const fetchHtml = this.deps.fetchHtml ?? (async (u: string) => { const r = await guardedFetch(u, { guard: this.deps.guard, maxBytes: 2_000_000, timeoutMs: 10_000 }); return r.ok ? r.body : null; });
      const pages: { url: string; headings: string[] }[] = [];
      for (const url of urls) {
        let html: string | null = null;
        try { html = await fetchHtml(url); } catch { html = null; }
        pages.push({ url, headings: html ? [...html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)].map((m) => m[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 60) : [] });
      }
      return { info_class: "observed", keyword: kw, unreachable: pages.filter((x) => x.headings.length === 0).map((x) => x.url), matrix: coverageMatrix(pages.filter((x) => x.headings.length > 0)) };
    });
  }

  /** Fetches each sameAs profile (SSRF-guarded, max 8) and checks it against the confirmed brand facts. A profile that cannot be fetched is "unreachable", not a mismatch. */
  @Post("projects/:projectId/presence/check-profiles")
  @Roles(...WRITE)
  checkProfiles(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as (BrandFacts & { sameAs?: string[] }) | undefined;
      if (!facts) return { info_class: "observed", profiles: null, note: "Save your brand facts first." };
      const fetchText = this.deps.fetchText ?? (async (u: string) => { const r = await guardedFetch(u, { guard: this.deps.guard, maxBytes: 1_000_000, timeoutMs: 10_000 }); return r.ok && r.body ? parseHtml(r.body, u).title + " " + r.body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ") : null; });
      const profiles = [];
      for (const url of (facts.sameAs ?? []).slice(0, 8)) {
        let text: string | null = null;
        try { text = await fetchText(url); } catch { text = null; }
        profiles.push(text === null ? { url, status: "unreachable" as const } : { url, status: "checked" as const, ...profileConsistency(facts, text) });
      }
      return { info_class: "observed", profiles };
    });
  }
}
