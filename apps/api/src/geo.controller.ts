import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { VISIBILITY_VERSION, SENTIMENT_METHOD, answerHistory, citationRate, citationSourceShare, collectionCoverage, mentionRate, normalizeText, promptSuggestions, sentimentOf, isQuestion, type AiAnswerSample } from "@ddseo/shared";
import type pg from "pg";
import { AI_QUEUE, type AiQueue } from "./queue.js";
import { assertWithinLimit, consumeRate } from "./usage.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, UserId, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const SCRIPTS = ["latin", "arabic", "transliterated"];

/** Topic (a plain label shared with keyword lists) and run schedule for a prompt list. */
/** Counts per label over the answers that mention the brand. Answers where the rules cannot tell are counted as unclear, never as neutral. */
function sentimentCounts(l: ("positive" | "neutral" | "negative" | null)[]) { return { positive: l.filter((x) => x === "positive").length, neutral: l.filter((x) => x === "neutral").length, negative: l.filter((x) => x === "negative").length, unclear: l.filter((x) => x === null).length }; }

export function parseListSettings(b: { topic?: unknown; schedule?: unknown } | undefined): { topic?: string | null; schedule?: string } {
  const o: { topic?: string | null; schedule?: string } = {};
  if (b?.topic !== undefined) { if (b.topic === null || b.topic === "") o.topic = null; else if (typeof b.topic === "string" && b.topic.trim().length <= 120) o.topic = b.topic.trim(); else throw new BadRequestException("topic must be 1-120 characters"); }
  if (b?.schedule !== undefined) { if (b.schedule === "off" || b.schedule === "daily" || b.schedule === "weekly") o.schedule = b.schedule; else throw new BadRequestException("schedule must be off, daily or weekly"); }
  return o;
}

interface Extraction { mentions: string[]; mentionsBrand: boolean; citedDomains: string[] }
type Row = { surface: string; method: string; status: string; answer_text: string | null; extraction: Extraction | null; corrected: Extraction | null };

/** GEO: prompt cohorts (versioned), brand aliases, AI answer metrics per surface and method. Interface and model_api are never merged. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class GeoController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool, @Inject(AI_QUEUE) private readonly queue: AiQueue) {}

  @Post("projects/:projectId/cohorts")
  @Roles(...WRITE)
  async create(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string,
    @Body() body: { name?: string; lang?: string; region?: string; topic?: string; schedule?: string; prompts?: string[]; aliases?: { alias?: string; script?: string }[] }) {
    const { topic, schedule } = parseListSettings(body);
    const name = body?.name?.trim(), lang = body?.lang?.toLowerCase(), region = body?.region?.toUpperCase();
    const prompts = (body?.prompts ?? []).map((p) => p.trim()).filter(Boolean);
    const aliases = (body?.aliases ?? []).map((a) => ({ alias: a.alias?.trim() ?? "", script: a.script ?? "latin" }));
    if (!name || name.length > 120 || !lang || !/^[a-z]{2,3}$/.test(lang) || !region || !/^[A-Z]{2}$/.test(region)) throw new BadRequestException("name, lang (2-3 letters) and region (2 letters) required");
    if (prompts.length === 0 || prompts.length > 200 || prompts.some((p) => p.length > 300)) throw new BadRequestException("1-200 prompts, max 300 chars each");
    if (aliases.length === 0 || aliases.some((a) => a.alias.length < 2 || a.alias.length > 120 || !SCRIPTS.includes(a.script))) throw new BadRequestException("at least one brand alias (2-120 chars; script latin|arabic|transliterated)");
    await assertWithinLimit(this.pool, t.orgId, "aiPrompts", prompts.length);
    return withTenant(t.orgId, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      const version = ((await db.query("SELECT coalesce(max(version), 0)::int AS v FROM prompt_cohorts WHERE project_id = $1 AND name = $2", [projectId, name])).rows[0].v as number) + 1;   // a changed cohort is a new version; history is never restated
      const id = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, version, lang, region, collection_policy, topic, schedule) VALUES ($1,$2,$3,$4,$5,$6,'{}',$7,$8) RETURNING id", [t.orgId, projectId, name, version, lang, region, topic ?? null, schedule ?? 'daily'])).rows[0].id as string;
      for (const p of prompts) await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,$3,'customer')", [t.orgId, id, p]);
      for (const a of aliases) await db.query("INSERT INTO brand_aliases (org_id, cohort_id, alias, script) VALUES ($1,$2,$3,$4)", [t.orgId, id, a.alias, a.script]);
      return { id, name, version, prompts: prompts.length, aliases: aliases.length };
    }, this.pool);
  }

  @Get("projects/:projectId/cohorts")
  async list(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string) {
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT c.id, c.name, c.version, c.lang, c.region, c.topic, c.schedule, (SELECT count(*)::int FROM prompts p WHERE p.cohort_id = c.id) AS prompts,
              (SELECT coalesce(json_agg(a.alias), '[]') FROM brand_aliases a WHERE a.cohort_id = c.id) AS aliases,
              (SELECT max(observed_at) FROM ai_answers x WHERE x.cohort_id = c.id) AS last_collected
         FROM prompt_cohorts c WHERE c.project_id = $1 ORDER BY c.name, c.version DESC`, [projectId])).rows, this.pool);
  }

  @Post("cohorts/:id/collect")
  @Roles(...WRITE)
  @HttpCode(202)
  async collect(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    if (!process.env.DFS_LOGIN || !process.env.DFS_PASSWORD) throw new ServiceUnavailableException("dataforseo_not_configured");
    const ok = await withTenant(t.orgId, async (db) => (await db.query("SELECT (SELECT count(*)::int FROM prompts WHERE cohort_id = c.id) AS n FROM prompt_cohorts c WHERE c.id = $1", [id])).rows[0], this.pool);
    if (!ok) throw new NotFoundException("cohort not found");
    await consumeRate(this.pool, t.orgId, "aiPromptRunsPerWeek", Math.max(1, ok.n));
    try { await this.queue.enqueue({ orgId: t.orgId, cohortId: id }); } catch { throw new ServiceUnavailableException("could not enqueue collection"); }
    return { status: "queued" };
  }

  /** Metrics per (surface, method) series. Corrections win over the generated extraction. Denominators are successful eligible answers; coverage shows what failed. */
  @Get("cohorts/:id/metrics")
  async metrics(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => {
      const cohort = (await db.query("SELECT c.id, c.name, c.version, p.root_url FROM prompt_cohorts c JOIN projects p ON p.id = c.project_id WHERE c.id = $1", [id])).rows[0];
      if (!cohort) throw new NotFoundException("cohort not found");
      const own = new URL(cohort.root_url).hostname.replace(/^www\./, "");
      const rows = (await db.query<Row>("SELECT surface, method, status, answer_text, extraction, corrected FROM ai_answers WHERE cohort_id = $1", [id])).rows;
      const aliases = (await db.query("SELECT alias FROM brand_aliases WHERE cohort_id = $1", [id])).rows.map((r) => r.alias as string);
      const series = new Map<string, Row[]>();
      for (const r of rows) series.set(`${r.method}:${r.surface}`, [...(series.get(`${r.method}:${r.surface}`) ?? []), r]);
      return {
        cohort: { id: cohort.id, name: cohort.name, version: cohort.version },
        series: [...series].map(([key, rs]) => {
          const samples: AiAnswerSample[] = rs.map((r) => { const e = r.corrected ?? r.extraction; return { status: r.status as AiAnswerSample["status"], eligible: true, mentionsBrand: !!e?.mentionsBrand, citedDomains: e?.citedDomains ?? [] }; });
          const sov = new Map<string, number>();
          for (const r of rs) if (r.status === "ok") for (const m of new Set(((r.corrected ?? r.extraction)?.mentions ?? []).map(normalizeText))) sov.set(m, (sov.get(m) ?? 0) + 1);
          return {
            method: key.split(":")[0], surface: key.split(":")[1], info_class: "observed",
            mentionRate: mentionRate(samples), citationRate: citationRate(samples, own), citationSourceShare: citationSourceShare(samples, own), coverage: collectionCoverage(samples, rs.length),
            mentionCounts: Object.fromEntries([...sov].sort((a, b) => b[1] - a[1])),
            sentiment: { info_class: "generated", method: SENTIMENT_METHOD, ...sentimentCounts(rs.filter((r) => r.status === "ok" && !!(r.corrected ?? r.extraction)?.mentionsBrand).map((r) => sentimentOf(r.answer_text, aliases))) },
          };
        }),
      };
    }, this.pool);
  }

  @Get("cohorts/:id/answers")
  async answers(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => (await db.query(
      `SELECT a.id, p.text AS prompt, a.surface, a.method, a.status, a.answer_text, a.citations, a.extraction, a.corrected, a.observed_at
         FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id WHERE a.cohort_id = $1 ORDER BY a.observed_at DESC LIMIT 200`, [id])).rows, this.pool);
  }


  /** Topic and schedule of one prompt list. A changed prompt set is a new version; these two settings are not part of the history. */
  @Patch("cohorts/:id")
  @Roles(...WRITE)
  async settings(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { topic?: string | null; schedule?: string }) {
    const st = parseListSettings(body), cols = Object.keys(st);
    if (!cols.length) throw new BadRequestException("nothing to change");
    return withTenant(t.orgId, async (db) => {
      const r = await db.query(`UPDATE prompt_cohorts SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`, [id, ...cols.map((c) => (st as Record<string, unknown>)[c])]);
      if (!r.rows[0]) throw new NotFoundException("cohort not found");
      return { id, updated: cols };
    }, this.pool);
  }

  /** Add prompts: copies the list into a new version (history is never restated). Counts against the free-tier prompt limit. */
  @Post("cohorts/:id/prompts")
  @Roles(...WRITE)
  async addPrompts(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Body() body: { prompts?: string[] }) {
    const add = [...new Set((body?.prompts ?? []).map((p) => String(p).trim()).filter(Boolean))];
    if (!add.length || add.length > 50 || add.some((p) => p.length > 300)) throw new BadRequestException("1-50 prompts, max 300 chars each");
    await assertWithinLimit(this.pool, t.orgId, "aiPrompts", add.length);
    return withTenant(t.orgId, async (db) => {
      const c = (await db.query("SELECT * FROM prompt_cohorts WHERE id = $1", [id])).rows[0];
      if (!c) throw new NotFoundException("cohort not found");
      const version = ((await db.query("SELECT max(version)::int AS v FROM prompt_cohorts WHERE project_id = $1 AND name = $2", [c.project_id, c.name])).rows[0].v as number) + 1;
      const nid = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, version, lang, region, collection_policy, topic, schedule) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [t.orgId, c.project_id, c.name, version, c.lang, c.region, JSON.stringify(c.collection_policy), c.topic, c.schedule])).rows[0].id as string;
      const have = (await db.query("SELECT text, origin FROM prompts WHERE cohort_id = $1", [id])).rows as { text: string; origin: string }[];
      const keep = new Set(have.map((p) => normalizeText(p.text)));
      for (const p of have) await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,$3,$4)", [t.orgId, nid, p.text, p.origin]);
      let added = 0;
      for (const p of add) if (!keep.has(normalizeText(p))) { await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,$3,'customer')", [t.orgId, nid, p]); added++; }
      await db.query("INSERT INTO brand_aliases (org_id, cohort_id, alias, script) SELECT org_id, $2, alias, script FROM brand_aliases WHERE cohort_id = $1", [id, nid]);
      return { id: nid, name: c.name, version, added };
    }, this.pool);
  }

  /** Prompt suggestions from tracked keywords and the questions seen in stored searches (generated wording, you choose which to keep). */
  @Get("cohorts/:id/suggestions")
  async suggestions(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string) {
    return withTenant(t.orgId, async (db) => {
      const c = (await db.query("SELECT id, project_id, lang, region FROM prompt_cohorts WHERE id = $1", [id])).rows[0];
      if (!c) throw new NotFoundException("cohort not found");
      const keywords = (await db.query("SELECT DISTINCT k.text FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 ORDER BY k.text LIMIT 60", [c.project_id])).rows.map((r) => r.text as string);
      const serps = (await db.query<{ items: { type: string; title?: string }[] | null }>("SELECT DISTINCT ON (subject_id) value->'items' AS items FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' ORDER BY subject_id, observed_at DESC LIMIT 200", [c.project_id])).rows;
      const paa = [...new Set(serps.flatMap((s) => (s.items ?? []).filter((i) => i.type === "people_also_ask" && i.title).map((i) => i.title!.trim())))].slice(0, 40);
      const gsc = (await db.query<{ q: string }>("SELECT value->>'query' AS q FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok') LIMIT 2000", [c.project_id])).rows.map((r) => r.q).filter((q) => q && isQuestion(q)).slice(0, 20);
      const existing = (await db.query("SELECT text FROM prompts WHERE cohort_id = $1", [id])).rows.map((r) => r.text as string);
      const suggestions = promptSuggestions({ keywords, questions: [...paa, ...gsc], region: c.region, lang: c.lang === "ar" ? "ar" : "en", existing });
      return { info_class: "generated", version: VISIBILITY_VERSION, evidence: { keywords: keywords.length, questions: paa.length + gsc.length }, suggestions: suggestions.length ? suggestions : null };
    }, this.pool);
  }

  /** Answer history: for each prompt on each AI surface, what changed between consecutive answers (brand gained/lost, sources, names, tone). Across list versions, matched by prompt text. */
  @Get("cohorts/:id/history")
  async history(@Tenant() t: TenantCtx, @Param("id", ParseUUIDPipe) id: string, @Query("limit") limit?: string) {
    return withTenant(t.orgId, async (db) => {
      const c = (await db.query("SELECT id, project_id, name FROM prompt_cohorts WHERE id = $1", [id])).rows[0];
      if (!c) throw new NotFoundException("cohort not found");
      const aliases = (await db.query("SELECT alias FROM brand_aliases WHERE cohort_id = $1", [id])).rows.map((r) => r.alias as string);
      const rows = (await db.query(
        `SELECT p.text AS prompt, a.surface, a.method, a.observed_at, a.answer_text, a.extraction, a.corrected FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id JOIN prompt_cohorts c ON c.id = a.cohort_id
          WHERE c.project_id = $1 AND c.name = $2 AND a.status = 'ok' ORDER BY a.observed_at`, [c.project_id, c.name])).rows as { prompt: string; surface: string; method: string; observed_at: string; answer_text: string | null; extraction: Extraction | null; corrected: Extraction | null }[];
      const by = new Map<string, typeof rows>();
      for (const r of rows) by.set(`${r.prompt}\u0000${r.method}\u0000${r.surface}`, [...(by.get(`${r.prompt}\u0000${r.method}\u0000${r.surface}`) ?? []), r]);
      const cap = Math.min(50, Math.max(1, Number(limit) || 20));
      const out = [...by].filter(([, rs]) => rs.length >= 2).map(([k, rs]) => {
        const [prompt, method, surface] = k.split("\u0000");
        const snaps = rs.map((r) => { const e = r.corrected ?? r.extraction; return { observedAt: new Date(r.observed_at).toISOString(), mentionsBrand: !!e?.mentionsBrand, mentions: e?.mentions ?? [], citedDomains: e?.citedDomains ?? [], sentiment: sentimentOf(r.answer_text, aliases), text: r.answer_text }; });
        return { prompt, method, surface, answers: rs.length, diffs: answerHistory(snaps).reverse().slice(0, 10) };
      }).filter((x) => x.diffs.some((d) => d.brand !== "same" || d.citedAdded.length || d.citedRemoved.length || d.mentionsAdded.length || d.mentionsRemoved.length || d.sentiment || (d.wordsChanged ?? 0) > 0)).slice(0, cap);
      return { info_class: "observed", sentiment_class: "generated", version: VISIBILITY_VERSION, series: out.length ? out : null };
    }, this.pool);
  }

  /** Analyst correction of the generated extraction. Only ok answers can be corrected. */
  @Post("answers/:id/correct")
  @Roles(...WRITE)
  async correct(@Tenant() t: TenantCtx, @UserId() userId: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: { mentionsBrand?: boolean; mentions?: string[]; citedDomains?: string[] }) {
    if (typeof body?.mentionsBrand !== "boolean") throw new BadRequestException("mentionsBrand (boolean) required");
    const corrected = { mentionsBrand: body.mentionsBrand, mentions: (body.mentions ?? []).map(String).slice(0, 50), citedDomains: (body.citedDomains ?? []).map(String).slice(0, 50), extractor: "analyst" };
    return withTenant(t.orgId, async (db) => {
      const r = await db.query("UPDATE ai_answers SET corrected = $2, corrected_by = $3 WHERE id = $1 AND status = 'ok' RETURNING id", [id, JSON.stringify(corrected), userId]);
      if (!r.rows[0]) throw new NotFoundException("answer not found or not correctable");
      return { id, corrected };
    }, this.pool);
  }
}
