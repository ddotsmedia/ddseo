import type { Db } from "@ddseo/db";
import { emptySignals, type PageRecord } from "@ddseo/crawler";
import type { EvidenceRef, StorageProvider } from "@ddseo/shared";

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

export async function savePage(db: Db, orgId: string, projectId: string, runId: string, p: PageRecord, templateKey: string, evidence?: EvidenceRef): Promise<void> {
  await db.query(
    `INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, status_code, fetch_status, redirect_chain, content_type, title, meta_robots,
       canonical, h1, hreflang, schema_blocks, outlinks, template_key, fetched_at, final_url, x_robots_tag, meta_description, fetch_error, bytes, sha256)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     ON CONFLICT (crawl_run_id, url) DO NOTHING`,
    [orgId, runId, p.url, p.depth, p.statusCode, p.fetchStatus, p.redirectChain, p.contentType, p.title, p.metaRobots,
      p.canonical, p.h1, JSON.stringify(p.hreflang), JSON.stringify(p.schemaBlocks), p.outlinks, templateKey, p.fetchedAt,
      p.finalUrl, p.xRobotsTag, p.metaDescription, p.error ?? null, p.bytes, p.sha256]);
  await db.query(
    `UPDATE crawl_pages SET page_signals = $3, bot_meta_robots = $4, security_headers = $5, redirect_statuses = $6,
       evidence_key = $7, evidence_sha256 = $8, evidence_bytes = $9, evidence_expires_at = $10 WHERE crawl_run_id = $1 AND url = $2`,
    [runId, p.url, JSON.stringify(p.signals), JSON.stringify(p.botMetaRobots), JSON.stringify(p.securityHeaders), p.redirectStatuses,
      evidence?.key ?? null, evidence?.sha256 ?? null, evidence?.bytes ?? null, evidence?.expiresAt ?? null]);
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
    redirectChain: r.redirect_chain, redirectStatuses: r.redirect_statuses ?? [], finalUrl: r.final_url ?? r.url, contentType: r.content_type, xRobotsTag: r.x_robots_tag,
    title: r.title, metaDescription: r.meta_description, metaRobots: r.meta_robots, canonical: r.canonical, h1: r.h1,
    hreflang: r.hreflang, schemaBlocks: r.schema_blocks, outlinks: r.outlinks, bytes: r.bytes, sha256: r.sha256,
    fetchedAt: new Date(r.fetched_at).toISOString(),
    // Pages stored before migration 0007 have {} here; defaults keep the rules total (new crawls are complete).
    signals: { ...emptySignals(), ...(r.page_signals ?? {}) },
    botMetaRobots: r.bot_meta_robots ?? {},
    securityHeaders: { hsts: false, csp: false, xContentTypeOptions: false, xFrameOptions: false, ...(r.security_headers ?? {}) },
  }));
}

/**
 * Consecutive completed crawls (including the current run) in which each URL answered with a temporary 302/307.
 * Only counts URLs that are temp-redirecting in the current run; a missing page in an earlier run breaks the streak.
 */
export async function tempRedirectStreaks(db: Db, projectId: string, runId: string, current: PageRecord[], lookback = 2): Promise<Map<string, number>> {
  const isTemp = (p: PageRecord) => p.redirectStatuses.some((s) => s === 302 || s === 307);
  const streak = new Map(current.filter(isTemp).map((p) => [p.url, 1]));
  if (streak.size === 0) return streak;
  const prev = await db.query(
    "SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' AND id <> $2 ORDER BY finished_at DESC NULLS LAST LIMIT $3",
    [projectId, runId, lookback]);
  const alive = new Set(streak.keys());
  for (const r of prev.rows) {
    const { rows } = await db.query(
      "SELECT url FROM crawl_pages WHERE crawl_run_id = $1 AND (302 = ANY(redirect_statuses) OR 307 = ANY(redirect_statuses))", [r.id]);
    const temp = new Set(rows.map((x) => x.url as string));
    for (const url of [...alive]) {
      if (temp.has(url)) streak.set(url, streak.get(url)! + 1); else alive.delete(url);
    }
  }
  return streak;
}

/** Deletes expired evidence objects (unless another unexpired page still references the same content-addressed key) and clears the refs. */
export async function purgeExpiredEvidence(db: Db, store: StorageProvider): Promise<number> {
  const { rows } = await db.query("SELECT DISTINCT evidence_key FROM crawl_pages WHERE evidence_key IS NOT NULL AND evidence_expires_at < now()");
  let removed = 0;
  for (const { evidence_key: key } of rows as { evidence_key: string }[]) {
    const live = await db.query("SELECT 1 FROM crawl_pages WHERE evidence_key = $1 AND evidence_expires_at >= now() LIMIT 1", [key]);
    if (live.rowCount === 0) { await store.delete(key); removed++; }
    await db.query("UPDATE crawl_pages SET evidence_key = NULL, evidence_sha256 = NULL, evidence_bytes = NULL, evidence_expires_at = NULL WHERE evidence_key = $1 AND evidence_expires_at < now()", [key]);
  }
  return removed;
}
