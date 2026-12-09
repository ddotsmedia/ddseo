import { BadRequestException, Body, Controller, Get, HttpException, Inject, Optional, NotFoundException, Param, ParseUUIDPipe, Put, Query, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { bestForPrompts, buildLlmsTxt, buildOrganizationJsonLd, checkAnswerAgainstFacts, citationGaps, citationSourceMap, journeyMatrix, sameAsIssues, type BrandFacts } from "@ddseo/shared";
import { kgSearch, wikidataSearch } from "@ddseo/providers";
import { normalizeText } from "@ddseo/shared";
import type pg from "pg";
import { PUBLIC_DEPS, type PublicDeps } from "./public.controller.js";
import { RateLimiter } from "./ratelimit.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, max = 50, len = 200) => (Array.isArray(v) ? v.map((x) => str(x, len)).filter(Boolean).slice(0, max) : []);

function parseFacts(b: any): BrandFacts {
  const name = str(b?.name, 120), url = str(b?.url, 300);
  try { if (!name || !/^https?:$/.test(new URL(url).protocol)) throw new Error(); } catch { throw new BadRequestException("name and an http(s) url are required"); }
  const price = b?.priceFrom && Number(b.priceFrom.amount) > 0 && /^[A-Z]{3}$/.test(String(b.priceFrom.currency)) ? { amount: Number(b.priceFrom.amount), currency: String(b.priceFrom.currency) } : undefined;
  return { name, url, services: list(b.services), locations: list(b.locations), ...(str(b.phone, 40) ? { phone: str(b.phone, 40) } : {}), ...(str(b.email, 120) ? { email: str(b.email, 120) } : {}), ...(str(b.hours, 120) ? { hours: str(b.hours, 120) } : {}), ...(price ? { priceFrom: price } : {}), sameAs: list(b.sameAs, 20, 300) };
}

/** Brand facts (owner-confirmed), GEO insights derived from stored AI answers, and prompt templates. Flags are generated candidates for analyst review. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class BrandController {
  private readonly limiter = new RateLimiter();
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Optional() @Inject(PUBLIC_DEPS) private readonly deps?: PublicDeps) {}

  @Get("projects/:projectId/brand-facts")
  async get(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      return (await db.query("SELECT facts, updated_at FROM brand_facts WHERE project_id = $1", [projectId])).rows[0] ?? { facts: null, updated_at: null };
    }, this.pool);
  }

  @Put("projects/:projectId/brand-facts")
  @Roles("owner", "admin", "analyst")
  async put(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown) {
    const facts = parseFacts(body);
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query(`INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,$3,$4)
                      ON CONFLICT (project_id) DO UPDATE SET facts = EXCLUDED.facts, updated_by = EXCLUDED.updated_by, updated_at = now()`, [t.orgId, projectId, JSON.stringify(facts), userId]);
      return { facts, issues: sameAsIssues(facts) };
    }, this.pool);
  }

  /** JSON-LD and llms.txt draft built only from confirmed facts. Nothing is deployed from here. */
  @Get("projects/:projectId/brand-facts/publish")
  async publish(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    const row = await withTenant(t.orgId, async (db) => (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0], this.pool);
    if (!row) throw new NotFoundException("no brand facts yet");
    const facts = row.facts as BrandFacts;
    return { jsonLd: buildOrganizationJsonLd(facts), llmsTxt: buildLlmsTxt(facts), issues: sameAsIssues(facts), note: "llms.txt is informational; there is no evidence it changes ranking or citation." };
  }

  /** Is the brand a known entity? Wikidata (no key) and Google Knowledge Graph (KG_API_KEY). Read-only; DDSEO never edits Wikidata. Sends only the brand name, on request, once a minute per organisation. */
  @Get("projects/:projectId/entity-check")
  async entityCheck(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("lang") lang?: string) {
    const row = await withTenant(t.orgId, async (db) => (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0], this.pool);
    if (!row) throw new NotFoundException("Save your brand facts first.");
    if (!this.limiter.take("entity:" + t.orgId, 1, 60_000).ok) throw new HttpException({ statusCode: 429, code: "rate_limited", message: "Entity checks are limited to one per minute. Please try again shortly." }, 429);
    const facts = row.facts as BrandFacts, l = lang === "ar" ? "ar" : "en", f = this.deps?.entityFetch ?? fetch;
    const [wd, kg] = await Promise.all([wikidataSearch(f, facts.name, l), kgSearch(f, process.env.KG_API_KEY ?? "", facts.name, l)]);
    const same = (a: string) => normalizeText(a) === normalizeText(facts.name);
    const host = new URL(facts.url).hostname.replace(/^www./, "");
    return {
      brand: facts.name, info_class: "observed",
      wikidata: wd.status === "ok" ? { status: "ok", matches: wd.data.map((e) => ({ ...e, exactName: same(e.label) })), exact: wd.data.some((e) => same(e.label)) } : { status: wd.status, matches: [], exact: false },
      knowledgeGraph: !process.env.KG_API_KEY ? { status: "not_configured", matches: [], exact: false }
        : kg.status === "ok" ? { status: "ok", matches: kg.data.map((e) => ({ ...e, exactName: same(e.name), sameSite: !!e.url && e.url.includes(host) })), exact: kg.data.some((e) => same(e.name) && !!e.url && e.url.includes(host)) } : { status: kg.status, matches: [], exact: false },
      sameAsIssues: sameAsIssues(facts),
      checklist: ["Wikidata and Reddit are edited by people, never by DDSEO.", "Add a Wikidata item only if the brand meets Wikidata's notability rules, with independent references.", "Keep name, website, address and profiles identical everywhere (see sameAs).", "Link official profiles from your site with sameAs in Organization JSON-LD."],
    };
  }

  @Get("cohorts/:id/insights")
  async insights(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => {
      const c = (await db.query("SELECT c.id, c.project_id, p.root_url FROM prompt_cohorts c JOIN projects p ON p.id = c.project_id WHERE c.id = $1", [id])).rows[0];
      if (!c) throw new NotFoundException("cohort not found");
      const own = new URL(c.root_url).hostname.replace(/^www\./, "");
      const competitors = (await db.query("SELECT domain FROM competitors WHERE project_id = $1", [c.project_id])).rows.map((r) => r.domain as string);
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [c.project_id])).rows[0]?.facts as BrandFacts | undefined;
      const rows = (await db.query<{ id: string; prompt: string; surface: string; method: string; answer_text: string; extraction: any; corrected: any }>(
        `SELECT a.id, p.text AS prompt, a.surface, a.method, a.answer_text, a.extraction, a.corrected FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id WHERE a.cohort_id = $1 AND a.status = 'ok'`, [id])).rows;
      const eff = rows.map((r) => ({ ...r, e: r.corrected ?? r.extraction }));
      const cited = eff.map((r) => ({ prompt: r.prompt, citedDomains: (r.e?.citedDomains ?? []) as string[] }));
      return {
        answers: rows.length,
        citationSources: citationSourceMap(cited, own, competitors),
        citationGaps: citationGaps(cited, own, competitors),
        journey: rows.length ? journeyMatrix(eff.map((r) => ({ prompt: r.prompt, mentionsBrand: !!r.e?.mentionsBrand }))) : null,
        factFlags: facts ? eff.flatMap((r) => checkAnswerAgainstFacts(r.answer_text, facts).map((f) => ({ answerId: r.id, prompt: r.prompt, surface: r.surface, method: r.method, ...f, state: "candidate" }))) : null,
      };
    }, this.pool);
  }

  @Get("prompt-templates")
  templates(@Query("category") category?: string, @Query("audience") audience?: string, @Query("city") city?: string, @Query("lang") lang?: string) {
    if (!category || !audience || (lang !== "en" && lang !== "ar")) throw new BadRequestException("category, audience and lang (en|ar) required");
    return { origin: "generated", prompts: bestForPrompts({ category: str(category, 80), audience: str(audience, 80), ...(city ? { city: str(city, 60) } : {}), lang }) };
  }
}
