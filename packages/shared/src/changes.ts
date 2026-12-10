import { createHash } from "node:crypto";

/**
 * Controlled change delivery. DDSEO prepares, previews, gets approval and verifies; customer-side agents pull approved changes and apply them.
 * Hashes let an agent refuse to overwrite a value that changed after the change was prepared (or after it was applied, on rollback).
 */
export const CHANGES_VERSION = "changes-v1";
export type ChangeKind = "title_meta" | "brand_facts" | "template_schema" | "internal_link";
export type ChangeField = "title" | "meta_description" | "jsonld" | "internal_link";
export type ChangeChannel = "wordpress_plugin" | "cloudflare_worker" | "api";
export type ChangeStatus = "pending_approval" | "approved" | "scheduled" | "paused" | "delivered" | "applied" | "verified" | "failed_verification" | "conflict" | "rejected" | "rollback_requested" | "rolled_back" | "rollback_conflict";

export const FIELD_FOR_KIND: Record<ChangeKind, ChangeField[]> = { title_meta: ["title", "meta_description"], brand_facts: ["jsonld"], template_schema: ["jsonld"], internal_link: ["internal_link"] };
/** Same normalisation in every agent: collapse whitespace and trim. Absent value = empty string. */
export const normaliseValue = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
export const valueHash = (s: string | null | undefined) => createHash("sha256").update(normaliseValue(s)).digest("hex");

const T: Record<ChangeStatus, ChangeStatus[]> = {
  pending_approval: ["approved", "rejected", "conflict"],
  approved: ["scheduled", "paused", "delivered", "rejected", "conflict"],
  scheduled: ["approved", "paused", "delivered", "rejected"],
  paused: ["approved", "scheduled", "rejected"],
  delivered: ["applied", "conflict"],
  applied: ["verified", "failed_verification", "rollback_requested"],
  verified: ["rollback_requested"],
  failed_verification: ["verified", "rollback_requested"],
  rollback_requested: ["rolled_back", "rollback_conflict"],
  conflict: [], rejected: [], rolled_back: [], rollback_conflict: [],
};
export const canTransition = (from: ChangeStatus, to: ChangeStatus) => T[from].includes(to);

/** Before/after preview shown to the approver. */
export function previewDiff(field: ChangeField, before: string | null, after: string) {
  const lines = [...(before ? [{ op: "-" as const, text: before }] : []), { op: "+" as const, text: after }];
  return { field, lines, text: lines.map((l) => `${l.op} ${l.text}`).join("\n"), isAddition: !before };
}

/** What a change looks like to an agent, and whether it is due. */
export function dueForDelivery(c: { status: ChangeStatus; scheduled_for: Date | string | null }, now = new Date()) {
  if (c.status === "rollback_requested" || c.status === "delivered") return true;
  if (c.status === "approved") return true;
  return c.status === "scheduled" && !!c.scheduled_for && new Date(c.scheduled_for).getTime() <= now.getTime();
}

/** Reads the current value of a field out of fetched HTML, for verification. jsonld/internal_link are checked by marker or target. */
export function fieldPresent(html: string, field: ChangeField, changeId: string, proposed: string): { present: boolean; value: string | null } {
  if (field === "title") { const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html); const v = m ? normaliseValue(m[1]!.replace(/<[^>]+>/g, "")) : null; return { present: v !== null && v === normaliseValue(proposed), value: v }; }
  if (field === "meta_description") { const m = /<meta[^>]+name=["']description["'][^>]*>/i.exec(html); const c = m ? /content=["']([^"']*)["']/i.exec(m[0]) : null; const v = c ? normaliseValue(c[1]) : null; return { present: v !== null && v === normaliseValue(proposed), value: v }; }
  if (field === "jsonld") { const has = html.includes(`data-ddseo="${changeId}"`); return { present: has, value: has ? "present" : null }; }
  let href = ""; try { href = (JSON.parse(proposed) as { href: string }).href; } catch { /* invalid proposed */ }
  const has = !!href && new RegExp(`href=["']${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i").test(html);
  return { present: has, value: has ? href : null };
}
