import { LICENCE_DAYS, dueReminder } from "@ddseo/shared";
import type pg from "pg";
import { sendMail, type SendFn } from "./mail.js";

const COPY = {
  day75: { kind: "reminder_75", subject: "Your DDSEO licence ends in about 15 days", text: (n: string) => `Your licence for ${n} ends in about 15 days. Open Licence in DDSEO and request a renewal to keep full access.` },
  day88: { kind: "reminder_88", subject: "Your DDSEO licence ends in 2 days", text: (n: string) => `Your licence for ${n} ends in 2 days. After that the workspace becomes read-only; your data is kept for 30 days. Request a renewal in Licence.` },
  expiry: { kind: "expired", subject: "Your DDSEO licence has ended", text: (n: string) => `Your licence for ${n} has ended. The workspace is read-only and your data will be deleted 30 days after expiry unless the licence is renewed. Request a renewal in Licence.` },
} as const;

export async function sendRedeemedEmail(pool: pg.Pool, to: string, orgName: string, expiresAt: Date, licenceId: string, send?: SendFn) {
  return sendMail(pool, { to, kind: "redeemed", subject: "Your DDSEO licence is active", body: `The licence for ${orgName} is active for ${LICENCE_DAYS} days, until ${expiresAt.toISOString().slice(0, 10)}.`, dedupeKey: `redeemed:${licenceId}` }, send);
}

/** Sends each due reminder once per licence and stage (outbox dedupe key). Safe to run hourly. Revoked/suspended licences get nothing. */
export async function sendDueReminders(pool: pg.Pool, now = new Date(), send?: SendFn): Promise<number> {
  const rows = (await pool.query(
    `SELECT l.id, l.redeemed_at, l.expires_at, l.org_name, u.email FROM licences l JOIN users u ON u.id = l.redeemed_by WHERE l.status = 'redeemed' AND NOT l.suspended`)).rows;
  let n = 0;
  for (const r of rows) {
    const due = dueReminder(new Date(r.redeemed_at), new Date(r.expires_at), now);
    if (!due) continue;
    const c = COPY[due];
    if ((await sendMail(pool, { to: r.email, kind: c.kind, subject: c.subject, body: c.text(r.org_name ?? "your organisation"), dedupeKey: `${c.kind}:${r.id}` }, send)) !== "duplicate") n++;
  }
  return n;
}
