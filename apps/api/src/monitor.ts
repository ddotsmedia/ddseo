import { withTenant } from "@ddseo/db";
import { connectTlsValidTo, guardedFetch, parseHtml, type GuardOptions } from "@ddseo/crawler";
import { DAILY_MIN_INTERVAL_MS, MONITOR_PAGE_CAP, UPTIME_MIN_INTERVAL_MS, daysUntil, diffSnapshot, expiryEvent, isOwnHost, monitorEventText, uptimeTransition, type MonitorEvent, type PageSnapshot } from "@ddseo/shared";
import type pg from "pg";
import { emitEvent, eligibleRecipients, pushToUsers, type EventDeps, type PushFn } from "./events.js";
import { sendMail, type SendFn } from "./mail.js";
import { planOf } from "./usage.js";

export interface MonitorDeps extends EventDeps {
  fetchPage?: (url: string, domain: string) => Promise<PageSnapshot & { ms: number | null }>;
  tlsValidTo?: (host: string) => Promise<Date | null>;
  domainExpiry?: (domain: string) => Promise<Date | null>;
  send?: SendFn;
  push?: PushFn;
  gapMs?: number;                 // pause between pages of one site (rate limit); 0 in tests
  tickMax?: number;               // projects handled per sweep tick (light mode cap)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UA = "DDSEOBot/0.1 (+https://ddotsseo.com/bot) site-monitor";

/**
 * Fetches ONE page of the project's own host. Redirects are followed by hand and only while they stay on the own host (or its www twin): a redirect to any other host
 * ends the check with the redirect status, so the monitor can never be used to probe third-party or internal addresses. The SSRF guard (ssrf.ts) still applies to every hop.
 */
export async function probePage(url: string, domain: string, guard: GuardOptions = {}): Promise<PageSnapshot & { ms: number | null }> {
  const t0 = Date.now();
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isOwnHost(cur, domain)) return { fetched: true, status: null, title: null, metaDescription: null, metaRobots: null, canonical: null, noindex: null, schemaTypes: null, ms: Date.now() - t0 };
    const r = await guardedFetch(cur, { guard, userAgent: UA, timeoutMs: 10_000, maxBytes: 1_000_000, maxRedirects: 0 });
    if (!r.ok && r.status !== null && r.status >= 300 && r.status < 400 && r.headers.location) { cur = new URL(r.headers.location, cur).toString(); if (!isOwnHost(cur, domain)) return { fetched: true, status: r.status, title: null, metaDescription: null, metaRobots: null, canonical: null, noindex: null, schemaTypes: null, ms: Date.now() - t0 }; continue; }
    if (r.status === null) return { fetched: false, status: null, title: null, metaDescription: null, metaRobots: null, canonical: null, noindex: null, schemaTypes: null, ms: null };
    const ms = Date.now() - t0, html = (r.headers["content-type"] ?? "").includes("html") && r.body ? parseHtml(r.body, cur) : null;
    const robots = `${html?.metaRobots ?? ""} ${r.headers["x-robots-tag"] ?? ""}`.toLowerCase();
    return { fetched: true, status: r.status, title: html ? html.title : null, metaDescription: html ? html.metaDescription : null, metaRobots: html ? html.metaRobots : null, canonical: html ? html.canonical : null, noindex: html ? /noindex/.test(robots) : null, schemaTypes: html ? [...new Set(html.schemaBlocks.filter((b) => b.valid).flatMap((b) => b.types))].sort() : null, ms };
  }
  return { fetched: true, status: null, title: null, metaDescription: null, metaRobots: null, canonical: null, noindex: null, schemaTypes: null, ms: Date.now() - t0 };
}

/** Domain registration expiry from RDAP (a public registry service; the request goes to one fixed host through the SSRF guard). null = unknown. */
export async function rdapExpiry(domain: string, guard: GuardOptions = {}): Promise<Date | null> {
  const labels = domain.split(".");
  for (let i = 0; i <= Math.max(0, labels.length - 2); i++) {
    const d = labels.slice(i).join(".");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) return null;
    const r = await guardedFetch(`https://rdap.org/domain/${encodeURIComponent(d)}`, { guard, userAgent: UA, timeoutMs: 10_000, maxBytes: 500_000, maxRedirects: 3 });
    if (r.ok && r.status === 200 && r.body) {
      try { const ev = (JSON.parse(r.body).events ?? []).find((e: { eventAction?: string; eventDate?: string }) => e.eventAction === "expiration"); const t = ev?.eventDate ? new Date(ev.eventDate) : null; return t && !Number.isNaN(t.getTime()) ? t : null; } catch { return null; }
    }
    if (r.status !== 404) return null;
  }
  return null;
}

interface MonitorRow { project_id: string; enabled: boolean; uptime_on: boolean; extra_pages: string[]; snapshot: Record<string, PageSnapshot>; notified: Record<string, number | null>; last_daily_at: Date | null; last_uptime_at: Date | null; name: string; domain: string; root_url: string }

async function loadRow(orgId: string, projectId: string, pool: pg.Pool): Promise<MonitorRow | undefined> {
  return withTenant(orgId, async (db) => (await db.query<MonitorRow>(
    "SELECT m.project_id, m.enabled, m.uptime_on, m.extra_pages, m.snapshot, m.notified, m.last_daily_at, m.last_uptime_at, p.name, p.domain, p.root_url FROM site_monitors m JOIN projects p ON p.id = m.project_id WHERE m.project_id = $1 AND p.archived_at IS NULL AND NOT p.is_demo", [projectId])).rows[0], pool);
}

/** Root page, pinned pages and the pages closest to the root in the latest crawl, own host only, capped by plan (light-mode cap). */
export async function keyPages(pool: pg.Pool, orgId: string, row: Pick<MonitorRow, "project_id" | "extra_pages" | "root_url" | "domain">, cap: number): Promise<string[]> {
  const fromCrawl = await withTenant(orgId, async (db) => (await db.query<{ url: string }>(
    `SELECT url FROM crawl_pages WHERE crawl_run_id = (SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1) AND status_code = 200 AND depth BETWEEN 1 AND 2 AND coalesce(content_type,'') LIKE '%html%' ORDER BY depth, length(url), url LIMIT $2`, [row.project_id, cap])).rows.map((r) => r.url), pool);
  return [...new Set([row.root_url, ...row.extra_pages, ...fromCrawl])].filter((u) => isOwnHost(u, row.domain)).slice(0, cap);
}

async function record(pool: pg.Pool, orgId: string, projectId: string, project: string, events: MonitorEvent[], deps: MonitorDeps) {
  if (!events.length) return;
  const ids = await withTenant(orgId, async (db) => { const out: string[] = []; for (const e of events) out.push((await db.query<{ id: string }>("INSERT INTO monitor_events (org_id, project_id, url, kind, severity, detail) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [orgId, projectId, e.url, e.kind, e.severity, JSON.stringify(e.detail)])).rows[0]!.id); return out; }, pool);
  const people = await eligibleRecipients(pool, orgId, deps.now);
  for (const [i, e] of events.entries()) {
    const id = ids[i]!;
    for (const p of people) {
      if (e.severity === "low" || (e.severity === "medium" && !p.ic)) continue;      // low items live on the Monitor page only; medium needs the instant-alert switch
      const text = monitorEventText(e, p.locale);
      await sendMail(pool, { to: p.email, kind: "monitor_alert", subject: p.locale === "ar" ? `تنبيه DDSEO · ${project}` : `DDSEO alert · ${project}`, body: `${text}\n\n${(process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com").replace(/\/$/, "")}${p.locale === "ar" ? "/ar" : ""}/dashboard/monitor`, dedupeKey: `mon:${id}:${p.user_id}` }, deps.send);
    }
    const crit = e.severity === "critical" || e.severity === "high";
    if (crit) await pushToUsers(pool, people.filter((p) => p.ic).map((p) => p.user_id), { title: `DDSEO · ${project}`, body: monitorEventText(e, "en"), url: "/dashboard/monitor" }, id, deps.push);
    await emitEvent(pool, orgId, { event: "monitor.alert", projectId, data: { kind: e.kind, severity: e.severity, url: e.url, text: monitorEventText(e, "en"), detail: e.detail }, dedupe: `mon:${id}` }, deps.now);
  }
}

/** One uptime ping (root page of the own host). Two failures in a row = down; first success afterwards = recovered. */
export async function checkUptime(pool: pg.Pool, orgId: string, projectId: string, deps: MonitorDeps = {}): Promise<{ ok: boolean | null }> {
  const row = await loadRow(orgId, projectId, pool); if (!row) return { ok: null };
  const now = deps.now ?? new Date();
  const snap = await (deps.fetchPage ?? ((u: string, d: string) => probePage(u, d, deps.guard)))(row.root_url, row.domain).catch(() => ({ fetched: false, status: null, ms: null }) as PageSnapshot & { ms: number | null });
  const ok = snap.fetched && snap.status !== null && snap.status < 500;
  const last = await withTenant(orgId, async (db) => {
    await db.query("INSERT INTO uptime_checks (org_id, project_id, checked_at, status, ms, ok) VALUES ($1,$2,$3,$4,$5,$6)", [orgId, projectId, now, snap.status, snap.ms, ok]);
    await db.query("UPDATE site_monitors SET last_uptime_at = $2 WHERE project_id = $1", [projectId, now]);
    await db.query("DELETE FROM uptime_checks WHERE project_id = $1 AND checked_at < $2", [projectId, new Date(now.getTime() - 35 * 86_400_000)]);
    return (await db.query<{ ok: boolean }>("SELECT ok FROM uptime_checks WHERE project_id = $1 ORDER BY checked_at DESC LIMIT 3", [projectId])).rows;
  }, pool);
  const tr = uptimeTransition(last);
  if (tr) await record(pool, orgId, projectId, row.name, [{ kind: tr === "down" ? "uptime_down" : "uptime_recovered", url: row.root_url, severity: tr === "down" ? "critical" : "low", detail: { status: snap.status } }], deps);
  return { ok };
}

/** The daily light check: key pages, certificate expiry, domain expiry. First run stores a baseline and reports nothing. */
export async function checkDaily(pool: pg.Pool, orgId: string, projectId: string, deps: MonitorDeps = {}): Promise<{ pages: number; events: number }> {
  const row = await loadRow(orgId, projectId, pool); if (!row) return { pages: 0, events: 0 };
  const now = deps.now ?? new Date(), plan = await planOf(pool, orgId);
  const cap = plan.tier === "free" ? MONITOR_PAGE_CAP.free : MONITOR_PAGE_CAP.growth;
  const urls = await keyPages(pool, orgId, row, cap), events: MonitorEvent[] = [], next: Record<string, PageSnapshot> = {};
  const probe = deps.fetchPage ?? ((u: string, d: string) => probePage(u, d, deps.guard));
  for (const [i, u] of urls.entries()) {
    if (i > 0) await sleep(deps.gapMs ?? 750);
    const cur = await probe(u, row.domain).catch(() => ({ fetched: false, status: null, title: null, metaDescription: null, metaRobots: null, canonical: null, noindex: null, schemaTypes: null, ms: null }) as PageSnapshot & { ms: number | null });
    const { ms: _ms, ...snap } = cur; void _ms;
    next[u] = snap;
    events.push(...diffSnapshot(u, row.snapshot[u], snap));
  }
  const notified = { ...row.notified }; let sslAt: Date | null = null, domAt: Date | null = null;
  sslAt = await (deps.tlsValidTo ?? ((h: string) => connectTlsValidTo(h, deps.guard)))(row.domain).catch(() => null);
  domAt = await (deps.domainExpiry ?? ((d: string) => rdapExpiry(d, deps.guard)))(row.domain).catch(() => null);
  for (const [k, kind, at] of [["ssl", "ssl_expiring", sslAt], ["domain", "domain_expiring", domAt]] as const) {
    if (!at) continue;
    const ev = expiryEvent(kind, row.domain, daysUntil(at, now), notified[k]);
    if (ev) { events.push(ev); notified[k] = (ev.detail as { step: number }).step; }
    else if (daysUntil(at, now) > 30) notified[k] = null;                 // renewed: announce again next time
  }
  await withTenant(orgId, (db) => db.query("UPDATE site_monitors SET snapshot = $2, notified = $3, ssl_expires_at = coalesce($4, ssl_expires_at), domain_expires_at = coalesce($5, domain_expires_at), last_daily_at = $6 WHERE project_id = $1", [projectId, JSON.stringify(next), JSON.stringify(notified), sslAt, domAt, now]), pool);
  await record(pool, orgId, projectId, row.name, events, deps);
  return { pages: urls.length, events: events.length };
}

/**
 * Background sweep (hourly for daily checks, every 5 minutes for uptime). Light-mode caps: at most `tickMax` projects (default 25) per tick, key pages capped by plan (3 free, 8 growth),
 * 750 ms between pages of one site, nothing runs for demo workspaces or workspaces whose licence is expired or suspended. main.ts only schedules this when DDSEO_SCHEDULERS is on.
 */
export async function sweepMonitors(pool: pg.Pool, mode: "daily" | "uptime", deps: MonitorDeps = {}): Promise<number> {
  const now = deps.now ?? new Date(), max = deps.tickMax ?? Number(process.env.MONITOR_TICK_MAX ?? 25);
  const idx = (await pool.query<{ org_id: string; ref_id: string }>("SELECT org_id, project_id AS ref_id FROM sweep_index WHERE kind = 'monitor' ORDER BY ref_id")).rows;
  let done = 0;
  for (const i of idx) {
    if (done >= max) break;
    const row = await loadRow(i.org_id, i.ref_id, pool).catch(() => undefined);
    if (!row?.enabled || (mode === "uptime" && !row.uptime_on)) continue;
    const last = mode === "daily" ? row.last_daily_at : row.last_uptime_at;
    if (last && now.getTime() - new Date(last).getTime() < (mode === "daily" ? DAILY_MIN_INTERVAL_MS : UPTIME_MIN_INTERVAL_MS)) continue;
    const plan = await planOf(pool, i.org_id);
    if (plan.licenceState === "expired" || plan.licenceState === "suspended") continue;
    try { if (mode === "daily") await checkDaily(pool, i.org_id, i.ref_id, deps); else await checkUptime(pool, i.org_id, i.ref_id, deps); done++; }
    catch (e) { console.error(JSON.stringify({ level: "warn", msg: "monitor.failed", mode, err: (e as Error).message })); }
  }
  return done;
}
