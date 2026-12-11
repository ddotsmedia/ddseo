import { withTenant, recordProgress } from "@ddseo/db";
import { AI_BOTS, crawl, checkAiBots, checkExternalLinks, externalOutlinks, checkHttpToHttps, tlsDaysLeft, type GuardOptions, type CrawlCheckpoint, type SiteProbeFns } from "@ddseo/crawler";
import { AI_SEARCH_BOTS, putEvidence, type EvidenceRef, type StorageProvider } from "@ddseo/shared";
import { runAudit, templateKey, RULESET_VERSION, freezeSnapshot, type Finding, type AuditContext } from "@ddseo/audit-rules";
import { savePage, loadPages, tempRedirectStreaks, purgeExpiredEvidence } from "./repo.js";
import type pg from "pg";

const MAX_EVIDENCE_BYTES = 2 * 1024 * 1024;

export interface RunOptions {
  guard?: GuardOptions; perHostIntervalMs?: number; concurrency?: number; shouldStop?: () => boolean; pool?: pg.Pool;
  /** Guarded site probes (external links, http->https, TLS expiry). Off when absent: probes hit third-party hosts. */
  probes?: SiteProbeFns;
  maxExternalLinks?: number;
  /** Evidence store for raw page HTML (sha256 + expiry). Off when absent. */
  storage?: StorageProvider;
  evidenceRetainDays?: number;
  /** Called with URLs of fixes verified by this run (IndexNow ping). Failures never fail the crawl. */
  /** HTML → PDF renderer (Playwright). Absent = no PDF; a render failure never fails the crawl. */
  renderPdf?: (html: string) => Promise<Uint8Array>;
  onVerifiedUrls?: (host: string, urls: string[]) => Promise<void>;
}

/** One crawl job: resumable crawl → stored pages/observations → findings → technical verification. */
type CrawlJobResult = { status: string; pages: number; findings: number; reportKey?: string | null };
/** Runs a crawl; any throw marks the run failed with a reason immediately (no waiting for the stale sweep), then rethrows. */
export async function runCrawlJob(orgId: string, runId: string, o: RunOptions = {}): Promise<CrawlJobResult> {
  try { return await runCrawlJobInner(orgId, runId, o); }
  catch (e) {
    const reason = `Crawl failed: ${(e as Error).message}`.slice(0, 500);
    await withTenant(orgId, (db) => db.query("UPDATE crawl_runs SET status = 'failed', finished_at = now(), failure_reason = $2 WHERE id = $1 AND status = 'running'", [runId, reason]), o.pool).catch(() => undefined);
    throw e;
  }
}

async function runCrawlJobInner(orgId: string, runId: string, o: RunOptions): Promise<CrawlJobResult> {
  const t = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant<T>(orgId, fn, o.pool);
  const run = await t(async (db) => (await db.query(
    "SELECT r.*, p.root_url, p.name AS project_name, p.is_demo FROM crawl_runs r JOIN projects p ON p.id = r.project_id WHERE r.id = $1", [runId])).rows[0]);
  if (!run) throw new Error(`crawl run ${runId} not found for org`);
  if (run.status === "completed") return { status: "completed", pages: run.pages_crawled, findings: 0 };
  await t((db) => db.query("UPDATE crawl_runs SET status = 'running', started_at = coalesce(started_at, now()), last_progress_at = now() WHERE id = $1", [runId]));

  let stopped = false;
  const evidence = new Map<string, EvidenceRef>();
  const summary = await crawl({
    startUrl: run.root_url, maxPages: run.max_pages, maxDepth: run.max_depth, guard: o.guard,
    concurrency: o.concurrency ?? Number(process.env.CRAWL_CONCURRENCY ?? 2), perHostIntervalMs: o.perHostIntervalMs ?? 1000,
    userAgent: process.env.CRAWL_USER_AGENT, resumeFrom: (run.checkpoint as CrawlCheckpoint | null) ?? undefined, checkpointEvery: 50,
    shouldStop: () => (stopped = !!o.shouldStop?.()),
    onBody: o.storage ? async (p, html) => {
      const body = new TextEncoder().encode(html);
      if (body.byteLength <= MAX_EVIDENCE_BYTES) evidence.set(p.url, await putEvidence(o.storage!, body, "text/html", { retainDays: o.evidenceRetainDays ?? 30 }));
    } : undefined,
    onPage: async (p) => {
      const ev = evidence.get(p.url);
      evidence.delete(p.url);
      await t(async (db) => { await savePage(db, orgId, run.project_id, runId, p, templateKey(p.url), ev); await db.query("UPDATE crawl_runs SET last_progress_at = now() WHERE id = $1", [runId]); });
    },
    onCheckpoint: async (cp) => { await t((db) => db.query("UPDATE crawl_runs SET checkpoint = $2, pages_crawled = $3, last_progress_at = now() WHERE id = $1", [runId, JSON.stringify(cp), cp.pagesDone])); },
  });
  if (stopped || summary.stoppedEarly) return { status: "interrupted", pages: summary.pagesCrawled, findings: 0 };

  const pages = await t((db) => loadPages(db, runId));
  // Site-level evidence. Probes (when enabled) only go through guardedFetch / guardedLookup (ssrf.ts); failures are unknown (null), never findings.
  const origin = new URL(run.root_url).origin;
  const siteProbes: NonNullable<AuditContext["probes"]> = {
    sitemapImageCount: summary.sitemapUrls.length ? summary.sitemapImageCount : null,
    tempRedirectRuns: await t((db) => tempRedirectStreaks(db, run.project_id, runId, pages)),
  };
  let externalStatus = new Map<string, number | null>();
  if (o.probes) {
    externalStatus = await checkExternalLinks(externalOutlinks(pages, run.root_url).slice(0, o.maxExternalLinks ?? 200), o.probes.headStatus, 2, 250);
    if (origin.startsWith("https://")) {
      siteProbes.httpRedirectsToHttps = await checkHttpToHttps(origin, o.probes.httpProbe);
      const validTo = await o.probes.tlsValidTo(new URL(origin).hostname);
      siteProbes.tlsDaysLeft = validTo ? tlsDaysLeft(validTo) : null;
    }
  }
  // Per-AI-bot robots.txt access (observed). Unknown = no robots.txt evidence: stored as no_data with no value.
  const botRows = checkAiBots(summary.robotsTxt, origin, [...new Set<string>([...AI_BOTS, ...AI_SEARCH_BOTS])]);
  await t(async (db) => {
    for (const b of botRows) {
      await db.query(
        `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, source_version, status, value)
         VALUES ($1,$2,'ai_bot_access',$3,'observed','ddseo-crawler','crawl_http',now(),$4,$5,$6)`,
        [orgId, run.project_id, b.bot, runId, b.status === "unknown" ? "no_data" : "ok", b.status === "unknown" ? null : JSON.stringify({ access: b.status })]);
    }
  });
  const findings = runAudit(pages, summary.sitemapUrls, undefined, summary.robotsStatus, summary.robotsBlocked, externalStatus, siteProbes);
  let verifiedUrls: string[] = [];
  await t(async (db) => {
    verifiedUrls = await persistFindings(db, orgId, run.project_id, runId, findings, new Set(pages.filter((p) => p.fetchStatus === "ok").map((p) => p.url)), summary.sitemapUrls.length > 0);
    await db.query("UPDATE crawl_runs SET status = 'completed', finished_at = now(), pages_crawled = $2, sitemap_urls = $3 WHERE id = $1",
      [runId, pages.length, summary.sitemapUrls]);
    await recordProgress(db, orgId, run.project_id, "crawl");
    await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,'worker','crawl.completed',$2,$3)",
      [orgId, runId, JSON.stringify({ pages: pages.length, findings: findings.length, ruleset: RULESET_VERSION })]);
  });
  if (verifiedUrls.length && o.onVerifiedUrls) await o.onVerifiedUrls(new URL(run.root_url).host, verifiedUrls).catch(() => {});
  // Report snapshot v0 (HTML) → storage. Retained a year; a PDF renderer is not wired yet.
  let reportKey: string | null = null;
  if (o.storage) {
    const snap = freezeSnapshot(findings, { projectName: run.project_name, createdAt: new Date().toISOString(), isDemo: run.is_demo });
    reportKey = (await putEvidence(o.storage, new TextEncoder().encode(snap.html), "text/html", { retainDays: 365 })).key;
    await t((db) => db.query("UPDATE crawl_runs SET report_key = $2 WHERE id = $1", [runId, reportKey]));
    if (o.renderPdf) {
      try {
        const pdf = await putEvidence(o.storage, await o.renderPdf(snap.html), "application/pdf", { retainDays: 365 });
        await t((db) => db.query("UPDATE crawl_runs SET report_pdf_key = $2 WHERE id = $1", [runId, pdf.key]));
      } catch (e) { console.error(JSON.stringify({ level: "warn", msg: "report.pdf_failed", err: (e as Error).message })); }
    }
    await t((db) => purgeExpiredEvidence(db, o.storage!));
  }
  return { status: "completed", pages: pages.length, findings: findings.length, reportKey };
}

const SITEMAP_RULES = new Set(["noindex-in-sitemap"]);

/** URLs a hit's evidence depends on (link targets, canonical, alternates, duplicates). */
function dependentUrls(detail: unknown): string[] {
  if (!detail || typeof detail !== "object") return [];
  return Object.values(detail as Record<string, unknown>).flatMap((v) =>
    typeof v === "string" && /^https?:\/\//.test(v) ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^https?:\/\//.test(x)) : []);
}

async function persistFindings(db: pg.PoolClient, orgId: string, projectId: string, runId: string, findings: Finding[], crawledOk: Set<string>, sitemapRead: boolean): Promise<string[]> {
  const seenIds: string[] = [];
  const verifiedUrls: string[] = [];
  for (const f of findings) {
    const { rows } = await db.query(
      `INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10)
       ON CONFLICT (project_id, rule_id, template_key) DO UPDATE SET
         rule_version = EXCLUDED.rule_version, affected_count = EXCLUDED.affected_count, last_seen_run = EXCLUDED.last_seen_run,
         evidence = EXCLUDED.evidence, state = CASE WHEN findings.state IN ('resolved','dismissed') THEN 'open' ELSE findings.state END
       RETURNING id`,
      [orgId, projectId, f.ruleId, f.ruleVersion, f.severity, f.templateKey, f.confidence, f.urls.length, runId,
        JSON.stringify({ title: f.title, recommendation: f.recommendation, crawl_run_id: runId, sample: f.urls.slice(0, 20) })]);
    const id = rows[0].id as string;
    seenIds.push(id);
    await db.query("DELETE FROM finding_urls WHERE finding_id = $1", [id]);
    for (const u of f.urls) await db.query("INSERT INTO finding_urls (org_id, finding_id, url, detail) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [orgId, id, u.url, JSON.stringify(u.detail ?? null)]);
    // Still present: any action waiting for verification fails it, with evidence.
    const waiting = await db.query("SELECT id FROM actions WHERE finding_id = $1 AND technical_status = 'awaiting_verification'", [id]);
    for (const a of waiting.rows) {
      await db.query("INSERT INTO validations (org_id, action_id, crawl_run_id, passed, evidence) VALUES ($1,$2,$3,false,$4)", [orgId, a.id, runId, JSON.stringify({ still_affected: f.urls.map((u) => u.url) })]);
      await db.query("UPDATE actions SET technical_status = 'failed_verification' WHERE id = $1", [a.id]);
    }
  }
  // Previously open findings not seen now: resolve ONLY if every previously affected URL was re-crawled OK.
  const stale = await db.query(
    "SELECT f.id, f.rule_id, array_agg(fu.url) AS urls, json_agg(fu.detail) AS details FROM findings f LEFT JOIN finding_urls fu ON fu.finding_id = f.id WHERE f.project_id = $1 AND f.state IN ('open','in_action') AND NOT (f.id = ANY($2::uuid[])) GROUP BY f.id",
    [projectId, seenIds]);
  for (const s of stale.rows) {
    const urls: string[] = (s.urls ?? []).filter(Boolean);
    const deps = (s.details ?? []).flatMap(dependentUrls);
    const unverified = [...urls, ...deps].filter((u) => !crawledOk.has(u));
    // Insufficient evidence: keep state, never claim a fix the run could not observe.
    if (unverified.length || (SITEMAP_RULES.has(s.rule_id) && !sitemapRead)) continue;
    await db.query("UPDATE findings SET state = 'resolved', resolved_at = now(), last_seen_run = $2 WHERE id = $1", [s.id, runId]);
    const acts = await db.query("SELECT id FROM actions WHERE finding_id = $1 AND technical_status IN ('in_progress','awaiting_verification')", [s.id]);
    for (const a of acts.rows) {
      await db.query("INSERT INTO validations (org_id, action_id, crawl_run_id, passed, evidence) VALUES ($1,$2,$3,true,$4)",
        [orgId, a.id, runId, JSON.stringify({ rule_id: s.rule_id, rechecked_urls: urls })]);
      await db.query("UPDATE actions SET technical_status = 'verified' WHERE id = $1", [a.id]);
    }
    if (acts.rows.length) verifiedUrls.push(...urls);
  }
  return verifiedUrls;
}
