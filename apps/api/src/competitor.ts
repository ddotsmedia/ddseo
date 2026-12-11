import { withTenant } from "@ddseo/db";
import { guardedFetch, parseSitemap, type GuardOptions } from "@ddseo/crawler";
import { newUrls, type CompetitorWatchDigest, competitorRankJumps, newCompetitorCitations, type CompetitorPos, type RankJump } from "@ddseo/shared";
import type pg from "pg";

export interface CompetitorDeps { guard?: GuardOptions; gapMs?: number; now?: Date; fetchText?: (url: string) => Promise<string | null> }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const URL_CAP = 2000, CHILD_CAP = 3;

/** Reads a competitor's public sitemap (https://domain/sitemap.xml, plus up to 3 child sitemaps). Every request goes through the SSRF guard. null = unreadable. */
export async function readSitemapUrls(domain: string, deps: CompetitorDeps = {}): Promise<string[] | null> {
  const get = deps.fetchText ?? (async (u: string) => { const r = await guardedFetch(u, { guard: deps.guard, timeoutMs: 12_000, maxBytes: 3_000_000, maxRedirects: 3 }); return r.ok && r.status === 200 ? r.body : null; });
  const first = await get(`https://${domain}/sitemap.xml`).catch(() => null);
  if (!first) return null;
  const root = parseSitemap(first), urls = new Set(root.urls);
  for (const child of root.sitemaps.slice(0, CHILD_CAP)) {
    if (urls.size >= URL_CAP) break;
    try { const u = new URL(child); if (u.hostname.replace(/^www\./, "") !== domain.replace(/^www\./, "")) continue; } catch { continue; }
    const body = await get(child).catch(() => null);
    if (body) for (const u of parseSitemap(body).urls) urls.add(u);
  }
  return [...urls].slice(0, URL_CAP);
}

/** Stores new competitor pages. The first read of a domain is a baseline (everything is "already there"); later reads add only URLs not seen before. */
export async function refreshCompetitorPages(pool: pg.Pool, orgId: string, projectId: string, deps: CompetitorDeps = {}): Promise<{ domains: number; added: number }> {
  const now = deps.now ?? new Date();
  const domains = await withTenant(orgId, async (db) => (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain LIMIT 5", [projectId])).rows.map((r) => r.domain), pool);
  let added = 0, read = 0;
  for (const [i, domain] of domains.entries()) {
    if (i > 0) await sleep(deps.gapMs ?? 1000);
    const urls = await readSitemapUrls(domain, deps);
    if (!urls) continue;
    read++;
    added += await withTenant(orgId, async (db) => {
      const known = new Set((await db.query<{ url: string }>("SELECT url FROM competitor_pages WHERE project_id = $1 AND domain = $2", [projectId, domain])).rows.map((r) => r.url));
      const baseline = known.size === 0, fresh = newUrls(known, urls).filter((u) => { try { return new URL(u).hostname.replace(/^www\./, "") === domain.replace(/^www\./, ""); } catch { return false; } });
      for (const u of fresh) await db.query("INSERT INTO competitor_pages (org_id, project_id, domain, url, baseline, first_seen_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (project_id, url) DO NOTHING", [orgId, projectId, domain, u, baseline, now]);
      return baseline ? 0 : fresh.length;
    }, pool);
  }
  await withTenant(orgId, (db) => db.query("INSERT INTO competitor_watch (org_id, project_id, last_run_at, last_status) VALUES ($1,$2,$3,$4) ON CONFLICT (project_id) DO UPDATE SET last_run_at = $3, last_status = $4", [orgId, projectId, now, domains.length === 0 ? "no_competitors" : read === 0 ? "unreadable" : "ok"]), pool);
  return { domains: read, added };
}

interface Item { type?: string; rank: number; domain?: string; url?: string }
/** Weekly view for one project: new competitor pages, rank jumps (two latest checks per keyword), new AI citations (this week vs the week before). */
export async function competitorWatch(pool: pg.Pool, orgId: string, projectId: string, now = new Date(), days = 7): Promise<CompetitorWatchDigest & { competitors: string[]; lastRunAt: Date | null; lastStatus: string | null }> {
  return withTenant(orgId, async (db) => {
    const competitors = (await db.query<{ domain: string }>("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain", [projectId])).rows.map((r) => r.domain);
    const w = (await db.query<{ last_run_at: Date | null; last_status: string | null }>("SELECT last_run_at, last_status FROM competitor_watch WHERE project_id = $1", [projectId])).rows[0];
    const pages = (await db.query<{ domain: string; url: string }>("SELECT domain, url FROM competitor_pages WHERE project_id = $1 AND NOT baseline AND first_seen_at > $2::timestamptz - make_interval(days => $3) ORDER BY first_seen_at DESC, url", [projectId, now, days])).rows;
    const byDomain = new Map<string, string[]>(); for (const p of pages) byDomain.set(p.domain, [...(byDomain.get(p.domain) ?? []), p.url]);
    const obs = competitors.length ? (await db.query<{ subject_id: string; items: Item[] | null; rn: number }>(
      `SELECT subject_id, value->'items' AS items, rn FROM (SELECT subject_id, value, (row_number() OVER (PARTITION BY subject_id ORDER BY observed_at DESC))::int rn FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND observed_at <= $2) x WHERE rn <= 2`, [projectId, now])).rows : [];
    const per = new Map<string, { cur?: CompetitorPos[]; prev?: CompetitorPos[] }>();
    for (const o of obs) { const e = per.get(o.subject_id) ?? {}, list = (o.items ?? []).filter((i) => i.type === "organic" && i.domain).map((i) => ({ domain: String(i.domain).replace(/^www\./, ""), rank: i.rank })); if (o.rn === 1) e.cur = list; else e.prev = list; per.set(o.subject_id, e); }
    const rankJumps: RankJump[] = [];
    for (const [kw, e] of per) if (e.cur && e.prev) rankJumps.push(...competitorRankJumps(kw, e.prev, e.cur, competitors.map((c) => c.replace(/^www\./, ""))));
    const ans = async (from: number, to: number) => (await db.query<{ prompt_id: string; surface: string; cited: string[] | null; observed_at: Date }>(
      "SELECT prompt_id, surface, coalesce(corrected, extraction)->'citedDomains' AS cited, observed_at FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo AND observed_at >= $2::timestamptz - make_interval(days => $3) AND observed_at < $2::timestamptz - make_interval(days => $4)", [projectId, now, from, to])).rows.map((r) => ({ promptId: r.prompt_id, surface: r.surface, citedDomains: (r.cited ?? []).map((d) => String(d).replace(/^www\./, "")), observedAt: r.observed_at }));
    const citations = competitors.length ? newCompetitorCitations(await ans(days * 2, days), await ans(days, 0), competitors.map((c) => c.replace(/^www\./, ""))) : [];
    return { competitors, lastRunAt: w?.last_run_at ?? null, lastStatus: w?.last_status ?? null, newPages: [...byDomain].map(([domain, us]) => ({ domain, count: us.length, sample: us.slice(0, 3) })), rankJumps, citations };
  }, pool);
}

/** Weekly sweep (light mode: 10 projects a tick, each project at most once in 6 days). */
export async function sweepCompetitors(pool: pg.Pool, deps: CompetitorDeps & { tickMax?: number } = {}): Promise<number> {
  const now = deps.now ?? new Date(), max = deps.tickMax ?? 10;
  const idx = (await pool.query<{ org_id: string; project_id: string }>("SELECT org_id, project_id FROM sweep_index WHERE kind = 'competitors'")).rows;
  let n = 0;
  for (const i of idx) {
    if (n >= max) break;
    const due = await withTenant(i.org_id, async (db) => !(await db.query("SELECT 1 FROM competitor_watch WHERE project_id = $1 AND last_run_at > $2::timestamptz - interval '6 days'", [i.project_id, now])).rows[0], pool);
    if (!due) continue;
    await refreshCompetitorPages(pool, i.org_id, i.project_id, deps).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "competitors.failed", err: (e as Error).message })));
    n++;
  }
  return n;
}
