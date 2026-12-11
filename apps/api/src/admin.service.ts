import { withTenant } from "@ddseo/db";
import type pg from "pg";
import { RateLimiter } from "./ratelimit.js";
import { sendMail, sendWhatsapp, type SendFn, type WhatsappFn } from "./mail.js";

/** Anything with query(): a pool or a client (tests run rules inside a rolled-back transaction). */
export type Q = Pick<pg.Pool, "query">;
export interface AdminCtx { userId: string; email: string; ip: string }

export const ADMIN_LIMITER = new RateLimiter();

/** The admins table is authoritative. ADMIN_EMAILS is only a bootstrap fallback while the table is empty. */
export async function isAdminEmail(pool: Q, email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const r = (await pool.query("SELECT count(*)::int AS n, bool_or(email = $1) AS me FROM admins", [e])).rows[0];
  if (r.n > 0) return r.me === true;
  return (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(e);
}

/** Current admin addresses: the admins table, or ADMIN_EMAILS only while that table is empty (same rule as isAdminEmail). */
export async function adminEmails(pool: Q): Promise<string[]> {
  const rows = (await pool.query("SELECT email FROM admins")).rows as { email: string }[];
  if (rows.length) return rows.map((r) => r.email.toLowerCase());
  return (process.env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/**
 * INTERNAL OWNER workspaces (owner decision 2026-12-11): a workspace whose 'owner'-role member is a current platform admin (and, unless ADMIN_REQUIRE_2FA=0, has two-factor on, so a squatted address earns nothing).
 * Derived at runtime from the admins table: no flag to maintain, removing the admin withdraws it. Gets Growth limits, no expiry; kept out of admin stats; shown in /admin with an "Owner workspace" badge.
 * Only the owner role counts: an admin who is merely a member of a customer workspace does not change that workspace's plan.
 */
export async function ownerOrgIds(pool: Q, onlyOrg?: string): Promise<Set<string>> {
  const emails = await adminEmails(pool);
  if (!emails.length) return new Set();
  const rows = (await pool.query(
    `SELECT DISTINCT m.org_id FROM admin_member_index m JOIN users u ON u.id = m.user_id
      WHERE m.role = 'owner' AND lower(u.email) = ANY($1) AND u.disabled_at IS NULL AND ($2::boolean OR u."twoFactorEnabled") AND ($3::uuid IS NULL OR m.org_id = $3)`,
    [emails, process.env.ADMIN_REQUIRE_2FA === "0", onlyOrg ?? null])).rows as { org_id: string }[];
  return new Set(rows.map((r) => r.org_id));
}
export const isOwnerOrg = async (pool: Q, orgId: string) => (await ownerOrgIds(pool, orgId)).has(orgId);

/** Every admin action is recorded: who, what, target, before/after, IP. Secrets are never passed in (callers pass masked values). */
export async function audit(pool: Q, ctx: AdminCtx, action: string, target: string | null, before?: unknown, after?: unknown): Promise<void> {
  await pool.query("INSERT INTO admin_audit_log (actor_user_id, actor_email, action, target, before, after, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [ctx.userId, ctx.email, action, target, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), ctx.ip]);
}

export class LastAdminError extends Error { constructor() { super("The last admin cannot be removed."); } }

/** Adds an admin (idempotent) and records it. */
export async function addAdmin(pool: Q, ctx: AdminCtx, email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const r = await pool.query("INSERT INTO admins (email, added_by) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING email", [e, ctx.email]);
  if (r.rows[0]) await audit(pool, ctx, "admin.add", e, undefined, { email: e });
  return !!r.rows[0];
}

/** Removes an admin unless that would leave none. The count is checked while the rows are locked, so two simultaneous removals cannot empty the table. */
export async function removeAdmin(pool: Q, ctx: AdminCtx, email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const rows = (await pool.query("SELECT email FROM admins FOR UPDATE")).rows as { email: string }[];
  if (!rows.some((r) => r.email === e)) return false;
  if (rows.length <= 1) throw new LastAdminError();
  await pool.query("DELETE FROM admins WHERE email = $1", [e]);
  await audit(pool, ctx, "admin.remove", e, { email: e }, undefined);
  return true;
}

export const SETTING_DEFAULTS = {
  signup_open: true, free_tools_open: true, schedulers_on: true, whatsapp_alerts: false, maintenance: false, licence_requests_manual: false,
  banner_en: "", banner_ar: "", whatsapp_number: "", notify_email: "", notify_whatsapp: false,
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getSettings(pool: Q): Promise<Record<string, unknown>> {
  const rows = (await pool.query("SELECT key, value FROM admin_settings")).rows as { key: string; value: unknown }[];
  return { ...SETTING_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
export async function getSetting<K extends SettingKey>(pool: Q, key: K): Promise<(typeof SETTING_DEFAULTS)[K]> {
  const r = (await pool.query("SELECT value FROM admin_settings WHERE key = $1", [key])).rows[0];
  return (r ? r.value : SETTING_DEFAULTS[key]) as (typeof SETTING_DEFAULTS)[K];
}

/** Workspaces from the directory (no tenant content), newest first; per-workspace statistics cover at most ADMIN_MAX_ORGS (default 300) so the panel stays fast. */
/** SQL: the user row (alias a) is not an internal account (e.g. the post-deploy smoke user). Internal accounts never count in admin stats or lists. */
export const NOT_INTERNAL = (a: string) => `NOT EXISTS (SELECT 1 FROM internal_accounts ia WHERE ia.email = lower(${a}.email))`;

/** Platform stats also leave out the admins themselves (they are staff, not sign-ups). */
export const NOT_STAFF = (a: string) => `${NOT_INTERNAL(a)} AND NOT EXISTS (SELECT 1 FROM admins ad WHERE ad.email = lower(${a}.email))`;

export async function listOrgs(pool: Q): Promise<{ org_id: string; name: string; is_demo: boolean; created_at: Date }[]> {
  return (await pool.query("SELECT org_id, name, is_demo, created_at FROM admin_org_index WHERE NOT EXISTS (SELECT 1 FROM admin_member_index m JOIN users u ON u.id = m.user_id JOIN internal_accounts ia ON ia.email = lower(u.email) WHERE m.org_id = admin_org_index.org_id) ORDER BY created_at DESC LIMIT $1", [Number(process.env.ADMIN_MAX_ORGS) || 300])).rows;
}

/** Visits each workspace in its own RLS context (the runtime role never sees two at once). Failures in one org are skipped. */
export async function eachOrg<T>(pool: pg.Pool, fn: (db: pg.PoolClient, org: { org_id: string; name: string }) => Promise<T>, orgs?: { org_id: string; name: string }[]): Promise<{ org_id: string; name: string; data: T }[]> {
  const out: { org_id: string; name: string; data: T }[] = [];
  for (const o of orgs ?? await listOrgs(pool)) {
    try { out.push({ ...o, data: await withTenant(o.org_id, (db) => fn(db, o), pool) }); } catch { /* one broken workspace must not hide the others */ }
  }
  return out;
}

const cache = new Map<string, { at: number; v: unknown }>();
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn(); cache.set(key, { at: Date.now(), v }); return v;
}
export const clearAdminCache = () => cache.clear();

export const csvCell = (v: unknown) => { let s = v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
export const toCsv = (cols: string[], rows: Record<string, unknown>[]) => [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");

export const PROVIDERS = [
  { id: "dataforseo", env: ["DFS_LOGIN", "DFS_PASSWORD"], label: "DataForSEO" },
  { id: "google", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], label: "Google (Search Console, GA4, Business Profile)" },
  { id: "pagespeed", env: ["PAGESPEED_API_KEY"], label: "PageSpeed Insights" },
  { id: "bing", env: ["BING_API_KEY"], label: "Bing Webmaster" },
  { id: "clarity", env: ["CLARITY_API_TOKEN"], label: "Microsoft Clarity" },
  { id: "knowledge_graph", env: ["KG_API_KEY"], label: "Google Knowledge Graph" },
  { id: "anthropic", env: ["ANTHROPIC_API_KEY"], label: "Anthropic (summaries)" },
  { id: "resend", env: ["RESEND_API_KEY"], label: "Resend (email)" },
  { id: "r2", env: ["R2_ACCESS_KEY_ID"], label: "Cloudflare R2 (storage)" },
  { id: "turnstile", env: ["TURNSTILE_SECRET"], label: "Cloudflare Turnstile" },
  { id: "stripe", env: ["STRIPE_SECRET_KEY"], label: "Stripe" },
] as const;

/** Optional owner alerts (admin Settings: notify_email, notify_whatsapp). Never throws; deduped through the outbox. WhatsApp stays in the outbox as no_provider until the Cloud API keys exist. */
export async function notifyOwner(pool: pg.Pool, m: { subject: string; body: string; dedupeKey: string }, deps: { send?: SendFn; whatsapp?: WhatsappFn } = {}): Promise<void> {
  try {
    const s = await getSettings(pool);
    const to = String(s.notify_email ?? "").trim();
    if (to) await sendMail(pool, { to, kind: "owner_alert", subject: m.subject, body: m.body, dedupeKey: `owner:${m.dedupeKey}` }, deps.send);
    if (s.notify_whatsapp === true && s.whatsapp_number) await sendWhatsapp(pool, { to: String(s.whatsapp_number), text: `${m.subject}\n${m.body}`.slice(0, 900), dedupeKey: `owner-wa:${m.dedupeKey}` }, deps.whatsapp);
  } catch { /* an alert must never break the action that caused it */ }
}
