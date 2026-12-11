import { withTenant } from "@ddseo/db";
import { guardedPost, type GuardOptions, type PostResult } from "@ddseo/crawler";
import { AUTO_DISABLE_FAILURES, MAX_DELIVERY_ATTEMPTS, chatBody, chatLine, decryptSecret, encKeyFromEnv, encryptSecret, retryDelayMs, signWebhook, type EventEnvelope, type EndpointKind, type WebhookEvent } from "@ddseo/shared";
import { randomUUID } from "node:crypto";
import type pg from "pg";

export type PostFn = (url: string, body: string, o: { headers?: Record<string, string>; guard?: GuardOptions; allowHttp?: boolean }) => Promise<PostResult>;
export interface PushPayload { title: string; body: string; url: string }
export type PushFn = (sub: { endpoint: string; p256dh: string; auth: string }, payload: PushPayload) => Promise<"sent" | "gone" | "failed">;
export interface EventDeps { post?: PostFn; push?: PushFn; now?: Date; guard?: GuardOptions; allowHttp?: boolean }

/** Push services a browser may hand us. Anything else is refused so a subscription can never aim our server at an internal address. */
export const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|jmt17\.google\.com)$/i;
export const pushEndpointOk = (raw: string) => { try { const u = new URL(raw); return u.protocol === "https:" && !u.username && !u.password && PUSH_HOSTS.test(u.hostname); } catch { return false; } };

const enc = (s: string) => encryptSecret(s, encKeyFromEnv());
const dec = (b: Buffer) => decryptSecret(b, encKeyFromEnv());
export const encryptUrl = enc;
export const decryptUrl = dec;

/** Queues one delivery per active endpoint subscribed to the event. dedupe makes repeated scans harmless. */
export async function emitEvent(pool: pg.Pool, orgId: string, e: { event: WebhookEvent; projectId: string | null; data: Record<string, unknown>; dedupe: string }, now = new Date()): Promise<number> {
  return withTenant(orgId, async (db) => {
    const eps = (await db.query<{ id: string }>("SELECT id FROM integration_endpoints WHERE active AND $1 = ANY(events)", [e.event])).rows;
    let n = 0;
    for (const ep of eps) {
      const env: EventEnvelope = { id: randomUUID(), event: e.event, createdAt: now.toISOString(), orgId, projectId: e.projectId, data: e.data };
      const r = await db.query("INSERT INTO integration_deliveries (org_id, endpoint_id, event, dedupe_key, payload) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint_id, dedupe_key) DO NOTHING RETURNING id", [orgId, ep.id, e.event, e.dedupe, JSON.stringify(env)]);
      n += r.rowCount ?? 0;
    }
    return n;
  }, pool);
}

/** Looks for new crawl completions, findings and rank moves since each endpoint's cursor and queues deliveries. Runs from the integrations sweep. */
export async function scanEvents(pool: pg.Pool, now = new Date()): Promise<number> {
  const orgs = (await pool.query<{ org_id: string }>("SELECT DISTINCT org_id FROM sweep_index WHERE kind = 'integration'")).rows;
  let queued = 0;
  for (const { org_id } of orgs) {
    queued += await withTenant(org_id, async (db) => {
      const eps = (await db.query<{ id: string; events: string[]; cursor_at: Date }>("SELECT id, events, cursor_at FROM integration_endpoints WHERE active")).rows;
      let n = 0;
      for (const ep of eps) {
        const since = ep.cursor_at, ins = async (event: WebhookEvent, projectId: string, data: Record<string, unknown>, dedupe: string) => {
          const env: EventEnvelope = { id: randomUUID(), event, createdAt: now.toISOString(), orgId: org_id, projectId, data };
          n += (await db.query("INSERT INTO integration_deliveries (org_id, endpoint_id, event, dedupe_key, payload) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint_id, dedupe_key) DO NOTHING", [org_id, ep.id, event, dedupe, JSON.stringify(env)])).rowCount ?? 0;
        };
        if (ep.events.includes("crawl.completed"))
          for (const r of (await db.query<{ id: string; project_id: string; pages_crawled: number }>("SELECT id, project_id, pages_crawled FROM crawl_runs WHERE status = 'completed' AND finished_at > $1 AND finished_at <= $2 ORDER BY finished_at LIMIT 50", [since, now])).rows)
            await ins("crawl.completed", r.project_id, { runId: r.id, pages: r.pages_crawled }, `crawl:${r.id}`);
        if (ep.events.includes("finding.created"))
          for (const f of (await db.query<{ id: string; project_id: string; rule_id: string; severity: string; affected_count: number; title: string | null }>(
            `SELECT f.id, f.project_id, f.rule_id, f.severity, f.affected_count, f.evidence->>'title' AS title FROM findings f JOIN crawl_runs r ON r.id = f.first_seen_run
              WHERE r.finished_at > $1 AND r.finished_at <= $2 AND f.state IN ('open','in_action') ORDER BY r.finished_at, f.id LIMIT 100`, [since, now])).rows)
            await ins("finding.created", f.project_id, { findingId: f.id, ruleId: f.rule_id, title: f.title ?? f.rule_id, severity: f.severity, affected: f.affected_count }, `finding:${f.id}`);
        if (ep.events.includes("rank.changed")) {
          const rows = (await db.query<{ project_id: string; subject_id: string; rank: number | null; observed_at: Date; rn: number }>(
            `SELECT project_id, subject_id, (value->>'rank')::int AS rank, observed_at, rn FROM (SELECT project_id, subject_id, value, observed_at, (row_number() OVER (PARTITION BY project_id, subject_id ORDER BY observed_at DESC))::int rn
               FROM observations WHERE subject_type = 'keyword_rank' AND status = 'ok' AND observed_at <= $2) x WHERE rn <= 2 AND EXISTS (SELECT 1 FROM observations o WHERE o.project_id = x.project_id AND o.subject_id = x.subject_id AND o.subject_type = 'keyword_rank' AND o.observed_at > $1 AND o.observed_at <= $2)`, [since, now])).rows;
          const by = new Map<string, { cur?: (typeof rows)[number]; prev?: (typeof rows)[number] }>();
          for (const r of rows) { const k = `${r.project_id}|${r.subject_id}`, e = by.get(k) ?? {}; if (r.rn === 1) e.cur = r; else e.prev = r; by.set(k, e); }
          for (const [, e] of by) if (e.cur && e.prev && e.cur.observed_at > since && e.cur.rank !== e.prev.rank && (e.cur.rank === null || e.prev.rank === null || Math.abs(e.cur.rank - e.prev.rank) >= 3))
            await ins("rank.changed", e.cur.project_id, { keyword: e.cur.subject_id, from: e.prev.rank, to: e.cur.rank }, `rank:${e.cur.subject_id}:${e.cur.observed_at.toISOString()}`);
        }
        await db.query("UPDATE integration_endpoints SET cursor_at = $2 WHERE id = $1", [ep.id, now]);
      }
      return n;
    }, pool);
  }
  return queued;
}

/** Builds the body and headers for one delivery. Webhooks get the signed JSON envelope; chat hooks one text line. */
export function buildRequest(kind: EndpointKind, secret: string | null, env: EventEnvelope, project: string, now: Date, locale: "en" | "ar" = "en") {
  if (kind !== "webhook") return { body: JSON.stringify(chatBody(chatLine(env, project, locale))), headers: {} as Record<string, string> };
  const body = JSON.stringify(env), ts = String(Math.floor(now.getTime() / 1000));
  return { body, headers: { "x-ddseo-event": env.event, "x-ddseo-delivery": env.id, "x-ddseo-timestamp": ts, ...(secret ? { "x-ddseo-signature": `sha256=${signWebhook(secret, ts, body)}` } : {}) } };
}

/** Sends due deliveries (pending, next attempt reached). 4 attempts with growing delays; blocked destinations are not retried. */
export async function deliverDue(pool: pg.Pool, deps: EventDeps = {}): Promise<{ sent: number; failed: number }> {
  const now = deps.now ?? new Date(), post = deps.post ?? ((u: string, b: string, o: { headers?: Record<string, string>; guard?: GuardOptions; allowHttp?: boolean }) => guardedPost(u, b, o));
  const orgs = (await pool.query<{ org_id: string }>("SELECT DISTINCT org_id FROM sweep_index WHERE kind = 'integration'")).rows;
  let sent = 0, failed = 0;
  for (const { org_id } of orgs) {
    const due = await withTenant(org_id, async (db) => (await db.query<{ id: string; endpoint_id: string; payload: EventEnvelope; attempts: number; kind: EndpointKind; url_enc: Buffer; secret_enc: Buffer | null }>(
      `SELECT d.id, d.endpoint_id, d.payload, d.attempts, e.kind, e.url_enc, e.secret_enc FROM integration_deliveries d JOIN integration_endpoints e ON e.id = d.endpoint_id
        WHERE d.status = 'pending' AND d.next_attempt_at <= $1 AND e.active ORDER BY d.next_attempt_at LIMIT 50`, [now])).rows, pool);
    for (const d of due) {
      const r = await attempt(pool, org_id, d, post, deps, now);
      if (r.ok) sent++; else failed++;
    }
  }
  return { sent, failed };
}

async function attempt(pool: pg.Pool, orgId: string, d: { id: string; endpoint_id: string; payload: EventEnvelope; attempts: number; kind: EndpointKind; url_enc: Buffer; secret_enc: Buffer | null }, post: PostFn, deps: EventDeps, now: Date): Promise<PostResult> {
  let res: PostResult;
  try {
    const project = d.payload.projectId ? ((await withTenant(orgId, async (db) => (await db.query<{ name: string }>("SELECT name FROM projects WHERE id = $1", [d.payload.projectId])).rows[0]?.name, pool)) ?? "DDSEO") : "DDSEO";
    const req = buildRequest(d.kind, d.secret_enc ? dec(d.secret_enc) : null, d.payload, project, now);
    res = await post(dec(d.url_enc), req.body, { headers: req.headers, guard: deps.guard, allowHttp: deps.allowHttp });
  } catch (e) { res = { ok: false, status: null, error: (e as Error).message.slice(0, 200) }; }
  await withTenant(orgId, async (db) => {
    const attempts = d.attempts + 1;
    const status = res.ok ? "sent" : res.blocked || attempts >= MAX_DELIVERY_ATTEMPTS ? (res.blocked ? "blocked" : "failed") : "pending";
    await db.query("UPDATE integration_deliveries SET status = $2, attempts = $3, http_status = $4, error = $5, sent_at = CASE WHEN $2 = 'sent' THEN $6 ELSE sent_at END, next_attempt_at = $7 WHERE id = $1", [d.id, status, attempts, res.status, res.ok ? null : res.error ?? null, now, status === "pending" ? new Date(now.getTime() + retryDelayMs(attempts)) : now]);
    await db.query("UPDATE integration_endpoints SET last_status = $2, last_at = $3, failures = CASE WHEN $4 THEN 0 ELSE failures + 1 END, active = CASE WHEN NOT $4 AND failures + 1 >= $5 THEN false ELSE active END WHERE id = $1", [d.endpoint_id, res.ok ? "ok" : res.blocked ? "blocked" : `failed: ${res.error ?? res.status}`, now, res.ok, AUTO_DISABLE_FAILURES]);
  }, pool);
  return res;
}

/** "Send a test": one immediate delivery with a sample event; the result is returned to the caller. */
export async function sendTest(pool: pg.Pool, orgId: string, endpointId: string, deps: EventDeps = {}): Promise<PostResult | null> {
  const now = deps.now ?? new Date();
  const row = await withTenant(orgId, async (db) => (await db.query<{ kind: EndpointKind; url_enc: Buffer; secret_enc: Buffer | null }>("SELECT kind, url_enc, secret_enc FROM integration_endpoints WHERE id = $1", [endpointId])).rows[0], pool);
  if (!row) return null;
  const env: EventEnvelope = { id: randomUUID(), event: "monitor.alert", createdAt: now.toISOString(), orgId, projectId: null, data: { kind: "test", text: "This is a test message from DDSEO.", test: true } };
  const req = buildRequest(row.kind, row.secret_enc ? dec(row.secret_enc) : null, env, "DDSEO", now);
  const post = deps.post ?? ((u: string, b: string, o: { headers?: Record<string, string>; guard?: GuardOptions; allowHttp?: boolean }) => guardedPost(u, b, o));
  const res = await post(dec(row.url_enc), req.body, { headers: req.headers, guard: deps.guard, allowHttp: deps.allowHttp }).catch((e: Error): PostResult => ({ ok: false, status: null, error: e.message.slice(0, 200) }));
  await withTenant(orgId, (db) => db.query("UPDATE integration_endpoints SET last_status = $2, last_at = now() WHERE id = $1", [endpointId, res.ok ? "ok" : res.blocked ? "blocked" : `failed: ${res.error ?? res.status}`]), pool);
  return res;
}

// ---------------------------------------------------------------- Web push
/** Real sender (web-push) when VAPID keys exist; otherwise "no_provider": the notification is recorded in the outbox and nothing leaves the server. */
export async function webPushSend(sub: { endpoint: string; p256dh: string; auth: string }, payload: PushPayload): Promise<"sent" | "gone" | "failed"> {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv || !pushEndpointOk(sub.endpoint)) return "failed";
  try {
    const wp = (await import("web-push")).default;
    wp.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@ddotsseo.com", pub, priv);
    await wp.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600 });
    return "sent";
  } catch (e) { const code = (e as { statusCode?: number }).statusCode; return code === 404 || code === 410 ? "gone" : "failed"; }
}
export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/** Notifies the given users on every subscribed device. Logged to the outbox (kind web_push) so there is an audit trail and a no_provider state until keys exist. */
export async function pushToUsers(pool: pg.Pool, userIds: string[], payload: PushPayload, dedupe: string, push: PushFn = webPushSend): Promise<number> {
  let n = 0;
  for (const uid of userIds) {
    const subs = (await pool.query<{ id: string; endpoint: string; p256dh: string; auth: string }>("SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s LEFT JOIN alert_prefs a ON a.user_id = s.user_id WHERE s.user_id = $1 AND coalesce(a.push_on, true)", [uid])).rows;
    if (!subs.length) continue;
    const ins = await pool.query("INSERT INTO email_outbox (to_email, kind, subject, body, dedupe_key, status) VALUES ($1,'web_push',$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id", [uid, payload.title, payload.body, `push:${dedupe}:${uid}`, push === webPushSend && !pushConfigured() ? "no_provider" : "queued"]);
    const id = ins.rows[0]?.id as string | undefined; if (!id) continue;
    if (push === webPushSend && !pushConfigured()) continue;
    let ok = false;
    for (const s of subs) { const r = await push(s, payload).catch(() => "failed" as const); if (r === "sent") { ok = true; n++; } if (r === "gone") await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [s.id]); }
    await pool.query("UPDATE email_outbox SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1", [id, ok ? "sent" : "failed"]);
  }
  return n;
}

/** Members who should hear about an event for this workspace: owner/admin/analyst, enabled, not internal, licence not expired. */
export async function eligibleRecipients(pool: pg.Pool, orgId: string, now = new Date()) {
  return (await pool.query<{ user_id: string; email: string; locale: "en" | "ar"; ic: boolean }>(
    `SELECT m.user_id, u.email, coalesce(p.locale, 'en') AS locale, coalesce(a.instant_critical, true) AS ic
       FROM admin_member_index m JOIN users u ON u.id = m.user_id JOIN admin_org_index oi ON oi.org_id = m.org_id
       LEFT JOIN user_prefs p ON p.user_id = u.id LEFT JOIN alert_prefs a ON a.user_id = u.id
      WHERE m.org_id = $1 AND m.role IN ('owner','admin','analyst') AND NOT oi.is_demo AND u.disabled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM internal_accounts ia WHERE ia.email = lower(u.email))
        AND NOT EXISTS (SELECT 1 FROM licences l WHERE l.redeemed_org = coalesce((SELECT agency_org_id FROM agency_link_index WHERE client_org_id = m.org_id), m.org_id) AND l.status = 'redeemed' AND (l.suspended OR l.expires_at < $2))`, [orgId, now])).rows;
}
