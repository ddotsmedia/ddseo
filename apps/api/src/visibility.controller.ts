import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Put, Query, Res, UseGuards } from "@nestjs/common";
import { withTenant, type Db } from "@ddseo/db";
import {
  PRESENCE_IDS, PRESENCE_PLATFORMS, VISIBILITY_VERSION, SENTIMENT_METHOD, aioPresence, answerReady, citationCsv, citationOpportunities, engineEnabled, paaTree, presenceChecklist, questionExplorer, rankSubject, readyCounts, sentimentOf,
  snippetOpportunities, toCsv, topicVisibility, whereYouAppear, type AiAnswerFull, type CitedAnswerRow, type PresenceManual, type SerpRow, type StoredItem,
} from "@ddseo/shared";
import type { Response } from "express";
import type pg from "pg";
import { hostOf } from "./keyword-intel.controller.js";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";

const WRITE = ["owner", "admin", "analyst"] as const;
const OUTREACH = ["new", "contacted", "won", "skipped"];

interface Loaded { own: string; competitors: string[]; rows: SerpRow[]; topics: string[]; topicKeywords: Map<string, string[]> }

/** AEO, search-visibility, where-you-appear, platform presence and AI citation opportunities (plan 2Z A1, G2, S1, S4, S5). Read models over stored observations; nothing here calls a provider. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class VisibilityController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private tx<T>(t: TenantCtx, fn: (db: Db) => Promise<T>) { return withTenant(t.orgId, fn, this.pool); }
  private meta(info: string) { return { info_class: info, version: VISIBILITY_VERSION }; }

  /** Latest stored check per tracked keyword x engine (one row each; desktop preferred). A topic is a keyword list name or a prompt list topic. A failed or missing check keeps the row but carries no rank and no items. */
  private async load(db: Db, projectId: string): Promise<Loaded> {
    const project = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
    if (!project) throw new NotFoundException("project not found");
    const own = hostOf(project.root_url) ?? "";
    const marketCountry = ((await db.query("SELECT country FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0]?.country as string | undefined) ?? "AE";
    const competitors = (await db.query("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain", [projectId])).rows.map((r) => r.domain as string);
    const sets = (await db.query<{ id: string; name: string; country: string | null; city: string | null; devices: string[]; engine: string }>("SELECT id, name, country, city, devices, engine FROM keyword_sets WHERE project_id = $1 ORDER BY name", [projectId])).rows;
    const kws = sets.length ? (await db.query<{ keyword_set_id: string; text: string }>("SELECT keyword_set_id, text FROM keywords WHERE keyword_set_id = ANY($1::uuid[]) ORDER BY text", [sets.map((s) => s.id)])).rows : [];
    const cand = sets.flatMap((s) => s.devices.flatMap((device) => kws.filter((k) => k.keyword_set_id === s.id).map((k) => ({ s, device, keyword: k.text, subj: rankSubject({ text: k.text, engine: s.engine, device, country: s.country ?? marketCountry, city: s.city, marketCountry }) }))));
    const ids = [...new Set(cand.map((c) => c.subj.id))];
    const obs = ids.length ? (await db.query<{ subject_id: string; status: string; observed_at: string; value: { rank?: number | null; url?: string | null; items?: StoredItem[] } | null }>(
      "SELECT DISTINCT ON (subject_id) subject_id, status, observed_at, value FROM observations WHERE project_id = $1 AND subject_type IN ('keyword_rank','keyword_rank_variant') AND subject_id = ANY($2) ORDER BY subject_id, observed_at DESC", [projectId, ids])).rows : [];
    const by = new Map(obs.map((o) => [o.subject_id, o]));
    const best = new Map<string, SerpRow>();
    for (const c of cand) {
      const o = by.get(c.subj.id), okRow = o?.status === "ok";
      const row: SerpRow = { topic: c.s.name, keyword: c.keyword, engine: c.s.engine, device: c.device, status: o?.status ?? null, rank: okRow ? o!.value?.rank ?? null : null, url: okRow ? o!.value?.url ?? null : null, items: okRow ? o!.value?.items ?? [] : [], observedAt: o ? new Date(o.observed_at).toISOString() : null };
      const key = `${row.topic}\u0000${row.engine}\u0000${row.keyword}`, cur = best.get(key);
      if (!cur || (row.status === "ok" && cur.status !== "ok") || (row.status === "ok" && cur.status === "ok" && row.device === "desktop" && cur.device !== "desktop")) best.set(key, row);
    }
    const cohortTopics = (await db.query("SELECT DISTINCT coalesce(topic, name) AS t FROM prompt_cohorts WHERE project_id = $1", [projectId])).rows.map((r) => r.t as string);
    const topics = [...new Map([...sets.map((s) => s.name), ...cohortTopics].map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b));
    const topicKeywords = new Map<string, string[]>();
    for (const s of sets) topicKeywords.set(s.name, kws.filter((k) => k.keyword_set_id === s.id).map((k) => k.text));
    return { own, competitors, rows: [...best.values()], topics, topicKeywords };
  }

  private async answers(db: Db, projectId: string, own: string) {
    const rows = (await db.query<{ topic: string; prompt: string; surface: string; method: string; status: string; answer_text: string | null; citations: { url: string; domain: string }[]; extraction: { mentionsBrand?: boolean; citedDomains?: string[] } | null; corrected: { mentionsBrand?: boolean; citedDomains?: string[] } | null; aliases: string[] }>(
      `SELECT coalesce(c.topic, c.name) AS topic, p.text AS prompt, a.surface, a.method, a.status, a.answer_text, a.citations, a.extraction, a.corrected,
              (SELECT coalesce(array_agg(b.alias), '{}') FROM brand_aliases b WHERE b.cohort_id = c.id) AS aliases
         FROM ai_answers a JOIN prompts p ON p.id = a.prompt_id JOIN prompt_cohorts c ON c.id = a.cohort_id
        WHERE a.project_id = $1 AND a.observed_at > now() - interval '90 days' AND NOT a.is_demo ORDER BY a.observed_at DESC LIMIT 3000`, [projectId])).rows;
    return rows.map((r) => {
      const e = r.corrected ?? r.extraction, men = r.status === "ok" && !!e?.mentionsBrand;
      const domains = new Set((e?.citedDomains ?? r.citations.map((c) => c.domain)).map((d) => d.replace(/^www\./, "").toLowerCase()));
      return { topic: r.topic, prompt: r.prompt, surface: r.surface, method: r.method, status: r.status, mentionsBrand: men, citedOwn: [...domains].some((d) => d === own || d.endsWith(`.${own}`)), sentiment: men ? sentimentOf(r.answer_text, r.aliases) : null, citations: r.status === "ok" ? r.citations : [] };
    });
  }

  private csv(res: Response, name: string, rows: Record<string, string | number>[], header: string): string {
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="${name}"`);
    return "﻿" + (rows.length ? toCsv(rows) : `${header}\r\n`);
  }

  /** AEO: question explorer (People also ask, saved Labs questions, Search Console questions), PAA tree, featured snippet opportunities, AI Overview presence and the answer-ready checklist per page. */
  @Get("projects/:projectId/aeo")
  async aeo(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("table") table: string | undefined, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const data = await this.tx(t, async (db) => {
      const l = await this.load(db, projectId);
      const gsc = (await db.query<{ q: string; imp: number }>("SELECT value->>'query' AS q, (value->>'impressions')::int AS imp FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok' AND observed_at = (SELECT max(observed_at) FROM observations WHERE project_id = $1 AND subject_type = 'gsc_query_page' AND status = 'ok') LIMIT 5000", [projectId])).rows;
      const labs = (await db.query<{ keyword: string; volume: number | null }>("SELECT DISTINCT ON (i.keyword) i.keyword, i.volume FROM keyword_list_items i JOIN keyword_lists k ON k.id = i.list_id WHERE k.project_id = $1 AND NOT i.is_demo ORDER BY i.keyword, i.added_at DESC LIMIT 2000", [projectId])).rows;
      const checked = l.rows.filter((r) => r.status === "ok" && r.engine === "google");
      const questions = questionExplorer(l.rows, l.own, { gsc: gsc.map((g) => ({ query: g.q, impressions: g.imp })), labs, topics: l.topicKeywords });
      const run = (await db.query("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY finished_at DESC NULLS LAST LIMIT 1", [projectId])).rows[0];
      const mapped = (await db.query("SELECT page_url FROM keyword_page_map WHERE project_id = $1", [projectId])).rows.map((r) => r.page_url as string);
      let pages: { url: string; title: string | null; target: boolean; checks: ReturnType<typeof answerReady>; counts: ReturnType<typeof readyCounts> }[] | null = null;
      if (run) {
        const cp = (await db.query<{ url: string; title: string | null; schema_blocks: { types?: string[] }[]; page_signals: Record<string, unknown> | null }>("SELECT url, title, schema_blocks, page_signals FROM crawl_pages WHERE crawl_run_id = $1 AND fetch_status = 'ok' AND coalesce(content_type, 'text/html') LIKE 'text/html%' ORDER BY depth, url LIMIT 400", [run.id])).rows;
        const want = new Set(mapped);
        const pick = [...cp.filter((p) => want.has(p.url)), ...cp.filter((p) => !want.has(p.url))].slice(0, 40);
        pages = pick.map((p) => { const checks = answerReady({ url: p.url, title: p.title, schemaTypes: (p.schema_blocks ?? []).flatMap((b) => b.types ?? []), signals: p.page_signals }); return { url: p.url, title: p.title, target: want.has(p.url), checks, counts: readyCounts(checks) }; });
      }
      const snippets = snippetOpportunities(l.rows, l.own), aio = aioPresence(l.rows, l.own);
      return {
        ...this.meta("observed"), evidence: { searchesChecked: checked.length, searchesTracked: l.rows.filter((r) => r.engine === "google").length },
        questions: questions.length ? questions : null,
        tree: checked.length ? paaTree(l.rows, l.own) : null,
        snippets: checked.length ? snippets : null,
        aio: checked.length ? { rows: aio, shown: aio.filter((a) => a.shown).length, citesYou: aio.filter((a) => a.ownCited).length, checked: aio.length } : null,
        pages,
      };
    });
    if (format === "csv") {
      if (table === "snippets") return this.csv(res, "snippet-opportunities.csv", (data.snippets?.opportunities ?? []).map((s) => ({ topic: s.topic, keyword: s.keyword, your_rank: s.ownRank, snippet_owner: s.snippetDomain, snippet_page: s.snippetUrl ?? "", checked_at: s.observedAt ?? "", info_class: "observed" })), "topic,keyword,your_rank,snippet_owner,snippet_page,checked_at,info_class");
      else if (table === "pages") return this.csv(res, "answer-ready-pages.csv", (data.pages ?? []).flatMap((p) => p.checks.map((c) => ({ page: p.url, check: c.label.en, result: c.state, fix: c.state === "fail" ? c.fix.en : "" }))), "page,check,result,fix");
      else return this.csv(res, "questions.csv", (data.questions ?? []).map((q) => ({ question: q.question, topic: q.topic, found_in: q.sources.join(" | "), seen_in_searches: q.seenIn, you_answer_it: q.ownAnswered === null ? "unknown" : q.ownAnswered ? "yes" : "no", volume_estimate: q.volume ?? "", search_console_impressions: q.impressions ?? "", info_class: "observed" })), "question,topic,found_in,seen_in_searches,you_answer_it,volume_estimate,search_console_impressions,info_class");
    }
    return data;
  }

  /** Search visibility: Google rankings, AI Overviews and AI answers per topic, side by side. No combined score. */
  @Get("projects/:projectId/search-visibility")
  async visibility(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const data = await this.tx(t, async (db) => {
      const l = await this.load(db, projectId), ans = await this.answers(db, projectId, l.own);
      const full: AiAnswerFull[] = ans.map((a) => ({ topic: a.topic, surface: a.surface, method: a.method, status: a.status, mentionsBrand: a.mentionsBrand, citedOwn: a.citedOwn, sentiment: a.sentiment }));
      const topics = topicVisibility(l.topics, l.rows, full, l.own);
      return { ...this.meta("observed"), sentiment: { info_class: "generated", method: SENTIMENT_METHOD }, noCombinedScore: true, own: l.own, topics: topics.length ? topics : null };
    });
    if (format === "csv") {
      return this.csv(res, "search-visibility.csv", (data.topics ?? []).flatMap((x) => {
        const base = { topic: x.topic };
        const g = { ...base, source: "Google rankings", method: "serp", checked: x.google?.checked ?? "", top_3: x.google?.top3 ?? "", top_10: x.google?.top10 ?? "", best_rank: x.google?.best ?? "", mentions: "", citations: "", info_class: "observed" };
        const a = { ...base, source: "Google AI Overview", method: "serp", checked: x.aio?.checked ?? "", top_3: "", top_10: "", best_rank: "", mentions: x.aio ? `${x.aio.shown} shown` : "", citations: x.aio?.citesYou ?? "", info_class: "observed" };
        return [g, a, ...x.ai.map((s) => ({ ...base, source: `AI answers: ${s.surface}`, method: s.method, checked: s.answers, top_3: "", top_10: "", best_rank: "", mentions: s.mentions, citations: s.citations, info_class: "observed" }))];
      }), "topic,source,method,checked,top_3,top_10,best_rank,mentions,citations,info_class");
    }
    return data;
  }

  /** Where you can appear: one row per topic; each surface is present / missing / eligible / unknown with the evidence. Bing and YouTube read the C2b engine data; no data is unknown, never zero. */
  @Get("projects/:projectId/where-you-appear")
  async appear(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const flags = { bing: engineEnabled("bing"), youtube: engineEnabled("youtube") };
    const data = await this.tx(t, async (db) => {
      const l = await this.load(db, projectId), ans = await this.answers(db, projectId, l.own);
      const table = whereYouAppear(l.topics, l.rows, ans, flags, l.own);
      return { ...this.meta("observed"), engines: flags, surfaces: ["google", "bing", "aio", "chatgpt", "gemini", "claude", "perplexity", "youtube"], topics: table.length ? table : null };
    });
    if (format === "csv") {
      return this.csv(res, "where-you-appear.csv", (data.topics ?? []).flatMap((x) => Object.entries(x.cells).map(([surface, c]) => ({ topic: x.topic, surface, state: c.state, evidence: c.evidence, info_class: "observed" }))), "topic,surface,state,evidence,info_class");
    }
    return data;
  }

  /** AI citation opportunities: sites that AI answers cite for your topics where your site was not cited; with the outreach status you set. CSV export is the outreach list. */
  @Get("projects/:projectId/citation-opportunities")
  async citations(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const data = await this.tx(t, async (db) => {
      const l = await this.load(db, projectId), ans = await this.answers(db, projectId, l.own);
      const ok = ans.filter((a) => a.status === "ok");
      const rows: CitedAnswerRow[] = ok.map((a) => ({ prompt: a.prompt, topic: a.topic, surface: a.surface, citations: a.citations }));
      const opps = citationOpportunities(rows, l.own, l.competitors);
      const status = new Map((await db.query("SELECT domain, status, note FROM citation_outreach WHERE project_id = $1", [projectId])).rows.map((r) => [r.domain as string, r as { status: string; note: string | null }]));
      return { ...this.meta("observed"), evidence: { answers: ok.length }, opportunities: ok.length ? opps.slice(0, 200).map((o) => ({ ...o, outreach: status.get(o.domain)?.status ?? "new", note: status.get(o.domain)?.note ?? null })) : null };
    });
    if (format === "csv") {
      const opps = data.opportunities ?? [];
      res.setHeader("content-type", "text/csv; charset=utf-8");
      res.setHeader("content-disposition", 'attachment; filename="citation-outreach-list.csv"');
      return "﻿" + citationCsv(opps, new Map(opps.map((o) => [o.domain, o.outreach])));
    }
    return data;
  }

  @Put("projects/:projectId/citation-outreach")
  @Roles(...WRITE)
  async outreach(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: { domain?: string; status?: string; note?: string }) {
    const domain = hostOf(body?.domain);
    if (!domain) throw new BadRequestException("domain must be a website address");
    if (!OUTREACH.includes(String(body?.status))) throw new BadRequestException(`status must be one of ${OUTREACH.join(", ")}`);
    const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim() : null;
    if (note && note.length > 500) throw new BadRequestException("note max 500 characters");
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query("INSERT INTO citation_outreach (org_id, project_id, domain, status, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (project_id, domain) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()", [t.orgId, projectId, domain, body.status, note]);
      return { domain, status: body.status };
    });
  }

  /** Platform presence checklist (10 platforms): found from your site's sameAs links or what you confirmed; consistency and last activity are entered by you where the platform shows them. DDSEO never posts to or manages accounts. */
  @Get("projects/:projectId/platform-presence")
  async presence(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("format") format: string | undefined, @Res({ passthrough: true }) res: Response) {
    const data = await this.tx(t, async (db) => {
      const p = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!p) throw new NotFoundException("project not found");
      const facts = (await db.query("SELECT facts FROM brand_facts WHERE project_id = $1", [projectId])).rows[0]?.facts as { sameAs?: string[] } | undefined;
      const manual = (await db.query<PresenceManual>("SELECT platform, profile_url, found, name_ok, description_ok, to_char(last_activity, 'YYYY-MM-DD') AS last_activity, checked_at FROM platform_presence WHERE project_id = $1", [projectId])).rows;
      return { ...this.meta("observed"), sameAsKnown: !!facts, note: "Information only. DDSEO never posts to or manages your accounts and shows no social rankings.", platforms: presenceChecklist(facts ? facts.sameAs ?? [] : null, manual, hostOf(p.root_url) ?? "") };
    });
    if (format === "csv") {
      return this.csv(res, "platform-presence.csv", data.platforms.map((r) => ({ platform: r.en, found: r.found === null ? "unknown" : r.found ? "yes" : "no", found_by: r.foundBy ?? "", linked_from_your_site: r.linkedFromSite === null ? "unknown" : r.linkedFromSite ? "yes" : "no", name_matches: r.nameOk === null ? "unknown" : r.nameOk ? "yes" : "no", description_matches: r.descriptionOk === null ? "unknown" : r.descriptionOk ? "yes" : "no", last_activity: r.lastActivity ?? "", profile: r.profileUrl ?? "" })), "platform,found,found_by,linked_from_your_site,name_matches,description_matches,last_activity,profile");
    }
    return data;
  }

  @Put("projects/:projectId/platform-presence/:platform")
  @Roles(...WRITE)
  async setPresence(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("platform") platform: string,
    @Body() body: { profileUrl?: string | null; found?: boolean | null; nameOk?: boolean | null; descriptionOk?: boolean | null; lastActivity?: string | null }) {
    if (!PRESENCE_IDS.includes(platform) || platform === "website") throw new BadRequestException("unknown platform");
    const tri = (v: unknown, n: string) => { if (v === undefined || v === null) return null; if (typeof v !== "boolean") throw new BadRequestException(`${n} must be true, false or null`); return v; };
    const found = tri(body?.found, "found"), nameOk = tri(body?.nameOk, "nameOk"), descriptionOk = tri(body?.descriptionOk, "descriptionOk");
    let url: string | null = null;
    if (body?.profileUrl) { try { const u = new URL(body.profileUrl); if (!/^https?:$/.test(u.protocol) || body.profileUrl.length > 500) throw new Error(); url = u.toString(); } catch { throw new BadRequestException("profileUrl must be an http(s) address"); } }
    let last: string | null = null;
    if (body?.lastActivity) {
      if (!PRESENCE_PLATFORMS.find((p) => p.id === platform)?.activity) throw new BadRequestException("this platform does not show a public last-activity date");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.lastActivity) || Number.isNaN(Date.parse(body.lastActivity)) || Date.parse(body.lastActivity) > Date.now() + 86_400_000) throw new BadRequestException("lastActivity must be a past date (YYYY-MM-DD)");
      last = body.lastActivity;
    }
    return this.tx(t, async (db) => {
      if (!(await db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rows[0]) throw new NotFoundException("project not found");
      await db.query(`INSERT INTO platform_presence (org_id, project_id, platform, profile_url, found, name_ok, description_ok, last_activity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (project_id, platform) DO UPDATE SET profile_url = EXCLUDED.profile_url, found = EXCLUDED.found, name_ok = EXCLUDED.name_ok, description_ok = EXCLUDED.description_ok, last_activity = EXCLUDED.last_activity, checked_at = now()`, [t.orgId, projectId, platform, url, found, nameOk, descriptionOk, last]);
      return { platform, saved: true };
    });
  }
}
