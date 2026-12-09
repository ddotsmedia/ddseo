import type { Db } from "@ddseo/db";
import { emptySignals, type PageRecord } from "@ddseo/crawler";

export async function createProject(db: Db, orgId: string, name: string, rootUrl: string, isDemo = false): Promise<string> {
  const u = new URL(rootUrl);
  const { rows } = await db.query("INSERT INTO projects (org_id, name, root_url, is_demo) VALUES ($1,$2,$3,$4) RETURNING id", [orgId, name, u.toString(), isDemo]);
  return rows[0].id;
}

export async function createCrawlRun(db: Db, orgId: string, projectId: string, o: { ruleVersion: string; maxPages: number; maxDepth: number }): Promise<string> {
  const { rows } = await db.query(
    "INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth) VALUES ($1,$2,$3,$4,$5) RETURNING id",
    [orgId, projectId, o.ruleVersion, o.maxPages, o.maxDepth]);
  return rows[0].id;
}

export async function savePage(db: Db, orgId: string, projectId: string, runId: string, p: PageRecord, templateKey: string): Promise<void> {
  await db.query(
    `INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, status_code, fetch_status, redirect_chain, content_type, title, meta_robots,
       canonical, h1, hreflang, schema_blocks, outlinks, template_key, fetched_at, final_url, x_robots_tag, meta_description, fetch_error, bytes, sha256)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     ON CONFLICT (crawl_run_id, url) DO NOTHING`,
    [orgId, runId, p.url, p.depth, p.statusCode, p.fetchStatus, p.redirectChain, p.contentType, p.title, p.metaRobots,
      p.canonical, p.h1, JSON.stringify(p.hreflang), JSON.stringify(p.schemaBlocks), p.outlinks, templateKey, p.fetchedAt,
      p.finalUrl, p.xRobotsTag, p.metaDescription, p.error ?? null, p.bytes, p.sha256]);
  await db.query(
    "UPDATE crawl_pages SET page_signals = $3, bot_meta_robots = $4, security_headers = $5 WHERE crawl_run_id = $1 AND url = $2",
    [runId, p.url, JSON.stringify(p.signals), JSON.stringify(p.botMetaRobots), JSON.stringify(p.securityHeaders)]);
  // Observed sample (blueprint §4): status is explicit, failed fetches carry no value.
  await db.query(
    `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, source_version, status, value)
     VALUES ($1,$2,'url',$3,'observed','ddseo-crawler','crawl_http',$4,$5,$6,$7)`,
    [orgId, projectId, p.url, p.fetchedAt, runId, p.fetchStatus === "ok" ? "ok" : p.fetchStatus,
      p.fetchStatus === "ok" ? JSON.stringify({ status_code: p.statusCode, redirects: p.redirectChain.length }) : null]);
}

export async function loadPages(db: Db, runId: string): Promise<PageRecord[]> {
  const { rows } = await db.query("SELECT * FROM crawl_pages WHERE crawl_run_id = $1", [runId]);
  return rows.map((r) => ({
    url: r.url, depth: r.depth, statusCode: r.status_code, fetchStatus: r.fetch_status, error: r.fetch_error ?? undefined,
    redirectChain: r.redirect_chain, finalUrl: r.final_url ?? r.url, contentType: r.content_type, xRobotsTag: r.x_robots_tag,
    title: r.title, metaDescription: r.meta_description, metaRobots: r.meta_robots, canonical: r.canonical, h1: r.h1,
    hreflang: r.hreflang, schemaBlocks: r.schema_blocks, outlinks: r.outlinks, bytes: r.bytes, sha256: r.sha256,
    fetchedAt: new Date(r.fetched_at).toISOString(),
    // Pages stored before migration 0007 have {} here; defaults keep the rules total (new crawls are complete).
    signals: { ...emptySignals(), ...(r.page_signals ?? {}) },
    botMetaRobots: r.bot_meta_robots ?? {},
    securityHeaders: { hsts: false, csp: false, xContentTypeOptions: false, xFrameOptions: false, ...(r.security_headers ?? {}) },
  }));
}
