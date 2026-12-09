import { withTenant } from "@ddseo/db";
import { READ_ONLY_RETENTION_DAYS, type StorageProvider } from "@ddseo/shared";
import type pg from "pg";
import { sendMail, type SendFn } from "./mail.js";

const DAY = 86_400_000;
const NOTICE_DAYS_BEFORE = 5;
/** Kept after a purge: the org shell, who belonged to it, and the audit trail (including the purge record itself). */
const KEEP = new Set(["organisations", "memberships", "audit_events"]);

/** Deletes every tenant row of one org (files first). Needs the owner role: observations are append-only for the runtime role by design. Rows are removed in dependency order by retrying on foreign-key failures; returns rows deleted per table. */
export async function purgeWorkspaceData(pool: pg.Pool, orgId: string, store: StorageProvider | null): Promise<Record<string, number>> {
  return withTenant(orgId, async (db) => {
    const tables = (await db.query("SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'org_id' AND table_name <> ALL($1)", [[...KEEP]])).rows.map((r) => r.table_name as string);
    if (store) {
      const keys = new Set<string>();
      for (const q of ["SELECT storage_key k FROM evidence_objects", "SELECT evidence_key k FROM crawl_pages WHERE evidence_key IS NOT NULL", "SELECT report_key k FROM crawl_runs WHERE report_key IS NOT NULL", "SELECT report_pdf_key k FROM crawl_runs WHERE report_pdf_key IS NOT NULL"]) for (const r of (await db.query(q)).rows) keys.add(r.k as string);
      for (const k of keys) await store.delete(k).catch(() => {});
    }
    const deleted: Record<string, number> = {};
    let pending = tables;
    for (let pass = 0; pass < tables.length + 2 && pending.length; pass++) {
      const next: string[] = [];
      for (const t of pending) {
        await db.query("SAVEPOINT p");
        try { const r = await db.query(`DELETE FROM "${t}"`); deleted[t] = (deleted[t] ?? 0) + (r.rowCount ?? 0); await db.query("RELEASE SAVEPOINT p"); }
        catch (e) { await db.query("ROLLBACK TO SAVEPOINT p"); if ((e as { code?: string }).code !== "23503") throw e; next.push(t); }   // still referenced: try again after its children
      }
      if (next.length === pending.length) throw new Error(`purge stuck on: ${next.join(", ")}`);
      pending = next;
    }
    await db.query("INSERT INTO audit_events (org_id, actor, action, target, detail) VALUES ($1,'system','workspace.purged',$3,$2)", [orgId, JSON.stringify({ rows: Object.values(deleted).reduce((a, b) => a + b, 0), tables: Object.keys(deleted).filter((t) => deleted[t]).length }), orgId]);
    return Object.fromEntries(Object.entries(deleted).filter(([, n]) => n > 0));
  }, pool);
}

/** Notice 5 days before deletion (runtime role), then deletion via the owner pool (only when one is supplied; otherwise nothing is deleted), then deletion 30 days after expiry. A renewal (extended expiry) or suspension cancels it. Idempotent; safe to run hourly. */
export async function sweepExpiredWorkspaces(pool: pg.Pool, o: { ownerPool?: pg.Pool | null; store?: StorageProvider | null; now?: Date; send?: SendFn } = {}): Promise<{ notified: number; purged: string[] }> {
  const now = o.now ?? new Date();
  const rows = (await pool.query(
    `SELECT l.id, l.redeemed_org AS org, l.expires_at, l.org_name, u.email FROM licences l JOIN users u ON u.id = l.redeemed_by
      WHERE l.status = 'redeemed' AND NOT l.suspended AND l.purged_at IS NULL AND l.expires_at < $1::timestamptz - make_interval(days => $2)`,
    [now, READ_ONLY_RETENTION_DAYS - NOTICE_DAYS_BEFORE])).rows;
  let notified = 0; const purged: string[] = [];
  for (const r of rows) {
    const due = new Date(new Date(r.expires_at).getTime() + READ_ONLY_RETENTION_DAYS * DAY);
    if (now < due) {
      const s = await sendMail(pool, { to: r.email, kind: "deletion_notice", subject: "Your DDSEO data will be deleted in 5 days", body: `Your licence for ${r.org_name ?? "your organisation"} ended and the workspace is read-only. Its data will be deleted on ${due.toISOString().slice(0, 10)} unless the licence is renewed. Request a renewal in Licence.`, dedupeKey: `deletion_notice:${r.id}` }, o.send);
      if (s !== "duplicate") notified++;
      continue;
    }
    if (!o.ownerPool) { console.error(JSON.stringify({ level: "warn", msg: "retention.purge_skipped", reason: "DB_OWNER_URL not set" })); continue; }
    await purgeWorkspaceData(o.ownerPool, r.org, o.store ?? null);
    await pool.query("UPDATE licences SET purged_at = now() WHERE id = $1", [r.id]);
    await sendMail(pool, { to: r.email, kind: "purged", subject: "Your DDSEO workspace data was deleted", body: `As announced, the data of ${r.org_name ?? "your organisation"} was deleted because the licence was not renewed within ${READ_ONLY_RETENTION_DAYS} days of expiry.`, dedupeKey: `purged:${r.id}` }, o.send);
    purged.push(r.org);
  }
  return { notified, purged };
}
