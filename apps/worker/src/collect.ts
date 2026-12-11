import { withTenant, type Db } from "@ddseo/db";
import {
  GoogleApiError, GoogleAuthError, ga4RunReport, urlInspect, gscSearchAnalytics, gscSitemaps, openTokens, refreshTokens, sealTokens,
  type FetchFn, type GoogleConfig,
} from "@ddseo/providers";
import { ObservationInput, AI_REFERRAL_RULE, classifyAiReferral, type ObservationStatus } from "@ddseo/shared";
import type pg from "pg";

export interface CollectDeps { cfg: GoogleConfig; key: Buffer; fetchFn?: FetchFn; pool?: pg.Pool; now?: () => Date }
export interface CollectResult { connectorId: string; observations: number; skipped: number; status: "ok" | "partial" | "needs_reauth" | "unavailable" }

const GSC_LAG_DAYS = 3;     // Search Console data settles ~2-3 days late
const REFRESH_MARGIN_MS = 120_000;
const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

interface Prop { kind: "gsc" | "ga4"; external_id: string }
interface Conn { id: string; project_id: string; status: string; token_ciphertext: Buffer | null; properties: Prop[] }

export type NewObs = Omit<ObservationInput, "isDemo" | "evidenceId" | "methodology" | "geo" | "lang" | "deviceOrSurface" | "sourceVersion"> & { sourceVersion: string };

/** Append-only and idempotent: the same subject/time/status from the same source is never inserted twice. */
export async function insertObservations(db: Db, orgId: string, rows: NewObs[]): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  for (const raw of rows) {
    const o = ObservationInput.parse(raw);       // enforces: non-ok carries no value, class/method pairing
    const r = await db.query(
      `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, observed_at, source_version, status, value)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
        WHERE NOT EXISTS (SELECT 1 FROM observations WHERE project_id = $2 AND source = $6 AND subject_type = $3 AND subject_id = $4 AND observed_at = $8 AND status = $10)`,
      [orgId, o.projectId, o.subjectType, o.subjectId, o.infoClass, o.source, o.method, o.observedAt, o.sourceVersion, o.status, o.value === null ? null : JSON.stringify(o.value)]);
    inserted += r.rowCount ?? 0;
  }
  return { inserted, skipped: rows.length - inserted };
}

/**
 * Returns a usable access token, refreshing and re-sealing it when close to expiry.
 * A revoked or rejected grant marks the connector needs_reauth and yields null (callers record "unavailable", not zeros).
 */
export async function getAccessToken(db: Db, connectorId: string, deps: CollectDeps): Promise<string | null> {
  const { rows } = await db.query<{ token_ciphertext: Buffer | null; status: string }>("SELECT token_ciphertext, status FROM connectors WHERE id = $1 FOR UPDATE", [connectorId]);
  const row = rows[0];
  if (!row?.token_ciphertext || row.status === "revoked" || row.status === "needs_reauth") return null;
  let tokens = openTokens(row.token_ciphertext, deps.key, connectorId);
  const now = (deps.now ?? (() => new Date()))();
  if (new Date(tokens.expiresAt).getTime() - now.getTime() < REFRESH_MARGIN_MS) {
    try {
      tokens = await refreshTokens(deps.cfg, tokens, deps.fetchFn ?? fetch, now);
    } catch (e) {
      if (e instanceof GoogleAuthError) {
        await db.query("UPDATE connectors SET status = 'needs_reauth', last_error = $2 WHERE id = $1", [connectorId, `refresh rejected: ${e.reason}`]);
        return null;
      }
      throw e;
    }
    await db.query("UPDATE connectors SET token_ciphertext = $2, token_expires_at = $3 WHERE id = $1", [connectorId, sealTokens(tokens, deps.key, connectorId), tokens.expiresAt]);
  }
  return tokens.accessToken;
}

const GSC_BASE = { infoClass: "connected" as const, source: "gsc", method: "connector_api" as const, sourceVersion: "webmasters-v3" };

/** One row per (query, page) in the window. No rows = nothing recorded (an absent row is unknown, not zero). */
function gscQueryPageObservations(projectId: string, end: string, rows: Awaited<ReturnType<typeof gscSearchAnalytics>>): NewObs[] {
  return rows.filter((r) => r.keys.length >= 2).map((r) => ({
    ...GSC_BASE, projectId, subjectType: "gsc_query_page", subjectId: `${r.keys[0]} :: ${r.keys[1]}`, observedAt: new Date(`${end}T00:00:00Z`), status: "ok" as const,
    value: { query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position },
  }));
}

/** Per-page totals over a past window; monthly equivalent is derived at read time from window_days. */
function gscBaselineObservations(projectId: string, end: string, window: "3m" | "6m", windowDays: number, rows: Awaited<ReturnType<typeof gscSearchAnalytics>>): NewObs[] {
  return rows.map((r) => ({
    ...GSC_BASE, projectId, subjectType: "gsc_page_baseline", subjectId: `${window}:${r.keys[0]}`, observedAt: new Date(`${end}T00:00:00Z`), status: "ok" as const,
    value: { page: r.keys[0], window, window_days: windowDays, clicks: r.clicks, impressions: r.impressions },
  }));
}

function gscObservations(projectId: string, site: string, start: string, end: string, byDate: Awaited<ReturnType<typeof gscSearchAnalytics>>, byPage: Awaited<ReturnType<typeof gscSearchAnalytics>>): NewObs[] {
  const base = { projectId, infoClass: "connected" as const, source: "gsc", method: "connector_api" as const, sourceVersion: "webmasters-v3" };
  const metrics = (r: { clicks: number; impressions: number; ctr: number; position: number }) => ({ clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position });
  const out: NewObs[] = [];
  if (byDate.length === 0) {
    out.push({ ...base, subjectType: "gsc_site_day", subjectId: site, observedAt: new Date(`${end}T00:00:00Z`), status: "no_data", value: null });
  }
  for (const r of byDate) out.push({ ...base, subjectType: "gsc_site_day", subjectId: site, observedAt: new Date(`${r.keys[0]}T00:00:00Z`), status: "ok", value: metrics(r) });
  for (const r of byPage) out.push({ ...base, subjectType: "url", subjectId: r.keys[0]!, observedAt: new Date(`${end}T00:00:00Z`), status: "ok", value: { ...metrics(r), window: { start, end } } });
  return out;
}

/** GA4 sessionSource rows: AI referral is classified by the versioned rule; key events = leads, purchaseRevenue = revenue. Empty report = no_data. */
function ga4SourceObservations(projectId: string, property: string, end: string, report: Awaited<ReturnType<typeof ga4RunReport>>): NewObs[] {
  const base = { projectId, infoClass: "connected" as const, source: "ga4", method: "connector_api" as const, sourceVersion: "ga4-data-v1beta", subjectType: "ga4_source_window", subjectId: property, observedAt: new Date(`${end}T00:00:00Z`) };
  const rows = report.rows ?? [];
  if (rows.length === 0) return [{ ...base, status: "no_data", value: null }];
  const names = report.metricHeaders.map((m) => m.name);
  return rows.map((r) => {
    const src = r.dimensionValues[0]!.value;
    const m = Object.fromEntries(names.map((n, i) => [n, Number(r.metricValues[i]!.value)]));
    return { ...base, subjectId: `${property}:${src}`, status: "ok" as const, value: { source: src, channel: classifyAiReferral(src), ...m, rule: { name: "ai_referral", version: AI_REFERRAL_RULE.version, text: AI_REFERRAL_RULE.text } } };
  });
}

function ga4Observations(projectId: string, property: string, end: string, report: Awaited<ReturnType<typeof ga4RunReport>>): NewObs[] {
  const base = { projectId, infoClass: "connected" as const, source: "ga4", method: "connector_api" as const, sourceVersion: "ga4-data-v1beta", subjectType: "ga4_site_day", subjectId: property };
  const rows = report.rows ?? [];
  if (rows.length === 0) return [{ ...base, observedAt: new Date(`${end}T00:00:00Z`), status: "no_data", value: null }];
  const names = report.metricHeaders.map((m) => m.name);
  return rows.map((r) => {
    const d = r.dimensionValues[0]!.value;                         // GA4 date: YYYYMMDD
    return {
      ...base, observedAt: new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`), status: "ok" as const,
      value: Object.fromEntries(names.map((n, i) => [n, Number(r.metricValues[i]!.value)])),
    };
  });
}

/** Priority pages from goals that are on the project's host and were not inspected in the last 24 hours. */
export async function priorityUrlsToInspect(db: Db, projectId: string, now: Date = new Date()): Promise<string[]> {
  const { rows } = await db.query<{ root_url: string; priority_pages: string[] }>(
    "SELECT p.root_url, coalesce(array_agg(u) FILTER (WHERE u IS NOT NULL), '{}') AS priority_pages FROM projects p LEFT JOIN goals g ON g.project_id = p.id LEFT JOIN LATERAL unnest(g.priority_pages) AS u ON true WHERE p.id = $1 GROUP BY p.root_url", [projectId]);
  const row = rows[0];
  if (!row) return [];
  const host = new URL(row.root_url).host.replace(/^www\./, "");
  const onHost = [...new Set(row.priority_pages)].filter((u) => { try { return new URL(u).host.replace(/^www\./, "") === host; } catch { return false; } });
  const recent = await db.query<{ subject_id: string }>(
    "SELECT DISTINCT subject_id FROM observations WHERE project_id = $1 AND subject_type = 'gsc_url_inspection' AND observed_at > $2::timestamptz - interval '24 hours' AND observed_at <= $2::timestamptz", [projectId, now]);
  const done = new Set(recent.rows.map((r) => r.subject_id));
  return onHost.filter((u) => !done.has(u));
}

/**
 * URL Inspection for priority pages. Quota-aware: at most GSC_INSPECT_PER_RUN per run (default 50); a 429 stops the run
 * and the remaining URLs are simply not recorded, so the next run picks them up. Failures never become zeros.
 */
export async function inspectPriorityPages(site: string, urls: string[], token: string, fetchFn: FetchFn, projectId: string, now: Date): Promise<NewObs[]> {
  const cap = Number(process.env.GSC_INSPECT_PER_RUN ?? 50);
  const base = { projectId, infoClass: "connected" as const, source: "gsc", method: "connector_api" as const, sourceVersion: "searchconsole-v1", subjectType: "gsc_url_inspection", observedAt: now };
  const rows: NewObs[] = [];
  for (const url of urls.slice(0, cap)) {
    try {
      const r = await urlInspect(token, site, url, fetchFn);
      rows.push({ ...base, subjectId: url, status: r ? "ok" : "no_data", value: r ? { verdict: r.verdict ?? null, coverage_state: r.coverageState ?? null, indexing_state: r.indexingState ?? null, robots_txt_state: r.robotsTxtState ?? null, page_fetch_state: r.pageFetchState ?? null, last_crawl_time: r.lastCrawlTime ?? null, google_canonical: r.googleCanonical ?? null, user_canonical: r.userCanonical ?? null, rich_results: r.richResults?.detectedItems ?? [] } : null });
    } catch (e) {
      if (e instanceof GoogleApiError && e.status === 429) break;   // quota: stop, do not record this URL
      if (e instanceof GoogleApiError) rows.push({ ...base, subjectId: url, status: "failed", value: null });
      else throw e;
    }
  }
  return rows;
}

/** Discover performance by day and submitted sitemaps (C7b). Empty = no_data (never zero); a failed call is recorded as failed. */
export async function gscExtraObservations(token: string, site: string, projectId: string, start: string, end: string, fetchFn: FetchFn): Promise<NewObs[]> {
  const base = { projectId, infoClass: "connected" as const, source: "gsc", method: "connector_api" as const, sourceVersion: "webmasters-v3" };
  const at = new Date(`${end}T00:00:00Z`);
  const out: NewObs[] = [];
  try {
    const rows = await gscSearchAnalytics(token, site, { startDate: start, endDate: end, dimensions: ["date"], type: "discover" }, fetchFn);
    if (rows.length === 0) out.push({ ...base, subjectType: "gsc_discover_day", subjectId: site, observedAt: at, status: "no_data", value: null });
    for (const r of rows) out.push({ ...base, subjectType: "gsc_discover_day", subjectId: site, observedAt: new Date(`${r.keys[0]}T00:00:00Z`), status: "ok", value: { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position } });
  } catch (e) {
    if (!(e instanceof GoogleApiError)) throw e;
    out.push({ ...base, subjectType: "gsc_discover_day", subjectId: site, observedAt: at, status: "failed", value: null });
  }
  try {
    const sm = await gscSitemaps(token, site, fetchFn);
    if (sm.length === 0) out.push({ ...base, subjectType: "gsc_sitemap", subjectId: site, observedAt: at, status: "no_data", value: null });
    const num = (v?: string) => (v === undefined || v === "" ? null : Number(v));
    for (const x of sm) {
      const c = x.contents ?? [];
      const sub = c.map((k) => num(k.submitted)).filter((n): n is number => n !== null), idx = c.map((k) => num(k.indexed)).filter((n): n is number => n !== null);
      out.push({ ...base, subjectType: "gsc_sitemap", subjectId: x.path, observedAt: at, status: "ok", value: {
        submitted: sub.length ? sub.reduce((a, b) => a + b, 0) : null, indexed: idx.length ? idx.reduce((a, b) => a + b, 0) : null,
        last_downloaded: x.lastDownloaded ?? null, last_submitted: x.lastSubmitted ?? null, errors: num(x.errors), warnings: num(x.warnings), pending: !!x.isPending, index_file: !!x.isSitemapsIndex } });
    }
  } catch (e) {
    if (!(e instanceof GoogleApiError)) throw e;
    out.push({ ...base, subjectType: "gsc_sitemap", subjectId: site, observedAt: at, status: "failed", value: null });
  }
  return out;
}

/** Collects GSC and GA4 data for every property selected on a Google connector, as `connected` observations. */
export async function collectGoogle(orgId: string, connectorId: string, deps: CollectDeps, o: { days?: number } = {}): Promise<CollectResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const t = <T>(fn: (db: Db) => Promise<T>) => withTenant(orgId, fn, deps.pool);
  const conn = await t(async (db) => (await db.query<Conn>(
    `SELECT c.id, c.project_id, c.status, c.token_ciphertext,
            coalesce(json_agg(json_build_object('kind', p.kind, 'external_id', p.external_id)) FILTER (WHERE p.id IS NOT NULL), '[]') AS properties
       FROM connectors c LEFT JOIN properties p ON p.connector_id = c.id WHERE c.id = $1 AND c.provider = 'google' GROUP BY c.id`, [connectorId])).rows[0]);
  if (!conn) throw new Error(`connector ${connectorId} not found for org`);

  const now = (deps.now ?? (() => new Date()))();
  const days = o.days ?? 28;
  const gscEnd = day(addDays(now, -GSC_LAG_DAYS)), gscStart = day(addDays(now, -GSC_LAG_DAYS - (days - 1)));
  const ga4End = day(addDays(now, -1)), ga4Start = day(addDays(now, -days));
  const unavailable = (p: Prop, status: ObservationStatus): NewObs => ({
    projectId: conn.project_id, infoClass: "connected", source: p.kind, method: "connector_api", sourceVersion: p.kind === "gsc" ? "webmasters-v3" : "ga4-data-v1beta",
    subjectType: p.kind === "gsc" ? "gsc_site_day" : "ga4_site_day", subjectId: p.external_id, observedAt: new Date(`${day(now)}T00:00:00Z`), status, value: null,
  });

  let observations = 0, skipped = 0, failed = 0;
  const record = async (rows: NewObs[]) => {
    const r = await t((db) => insertObservations(db, orgId, rows));
    observations += r.inserted; skipped += r.skipped;
  };

  const token = await t((db) => getAccessToken(db, connectorId, { ...deps, fetchFn }));
  if (!token) {
    await record(conn.properties.map((p) => unavailable(p, "unavailable")));
    return { connectorId, observations, skipped, status: conn.status === "revoked" ? "unavailable" : "needs_reauth" };
  }

  for (const p of conn.properties) {
    try {
      if (p.kind === "gsc") {
        const byDate = await gscSearchAnalytics(token, p.external_id, { startDate: gscStart, endDate: gscEnd, dimensions: ["date"] }, fetchFn);
        const byPage = await gscSearchAnalytics(token, p.external_id, { startDate: gscStart, endDate: gscEnd, dimensions: ["page"], rowLimit: 1000 }, fetchFn);
        await record(gscObservations(conn.project_id, p.external_id, gscStart, gscEnd, byDate, byPage));
        // Query x page (keyword mapping, cannibalisation, zero-click) and 3/6-month page baselines (content decay).
        const byQP = await gscSearchAnalytics(token, p.external_id, { startDate: gscStart, endDate: gscEnd, dimensions: ["query", "page"], rowLimit: 5000 }, fetchFn);
        await record(gscQueryPageObservations(conn.project_id, gscEnd, byQP));
        await record(await gscExtraObservations(token, p.external_id, conn.project_id, gscStart, gscEnd, fetchFn));
        for (const [label, span] of [["3m", 90], ["6m", 180]] as const) {
          const end = day(addDays(now, -GSC_LAG_DAYS - days)), start = day(addDays(now, -GSC_LAG_DAYS - days - (span - 1)));
          const rows = await gscSearchAnalytics(token, p.external_id, { startDate: start, endDate: end, dimensions: ["page"], rowLimit: 1000 }, fetchFn);
          await record(gscBaselineObservations(conn.project_id, gscEnd, label, span, rows));
        }
        const toInspect = await t((db) => priorityUrlsToInspect(db, conn.project_id, now));
        if (toInspect.length) await record(await inspectPriorityPages(p.external_id, toInspect, token, fetchFn, conn.project_id, now));
      } else {
        const report = await ga4RunReport(token, p.external_id, { startDate: ga4Start, endDate: ga4End, dimensions: ["date"], metrics: ["sessions", "totalUsers", "engagedSessions", "keyEvents", "purchaseRevenue"] }, fetchFn);
        await record(ga4Observations(conn.project_id, p.external_id, ga4End, report));
        const bySource = await ga4RunReport(token, p.external_id, { startDate: ga4Start, endDate: ga4End, dimensions: ["sessionSource"], metrics: ["sessions", "keyEvents", "purchaseRevenue"], limit: 500 }, fetchFn);
        await record(ga4SourceObservations(conn.project_id, p.external_id, ga4End, bySource));
      }
    } catch (e) {
      failed++;
      if (e instanceof GoogleAuthError && e.reason === "unauthorized") {
        await t((db) => db.query("UPDATE connectors SET status = 'needs_reauth', last_error = 'access token rejected' WHERE id = $1", [connectorId]));
        await record([unavailable(p, "unavailable")]);
      } else if (e instanceof GoogleAuthError) {
        await record([unavailable(p, "refused")]);       // forbidden: the Google account cannot read this property
      } else if (e instanceof GoogleApiError) {
        await record([unavailable(p, "failed")]);
      } else throw e;
    }
  }

  await t((db) => db.query(
    failed === conn.properties.length && failed > 0
      ? "UPDATE connectors SET last_error = 'collection failed for every property' WHERE id = $1 AND status <> 'needs_reauth'"
      : "UPDATE connectors SET last_ok_at = now(), last_error = NULL WHERE id = $1 AND status NOT IN ('needs_reauth','revoked')", [connectorId]));
  return { connectorId, observations, skipped, status: failed === 0 ? "ok" : "partial" };
}
