import { createHmac, randomInt } from "node:crypto";

/** Launch licence model (owner decision 2026-12-09): free key, Growth features for 90 days, per-month limits as a cost guard. */
export const LICENCE_DAYS = 90;
export const LICENCE_LIMITS = { projects: 3, crawledPagesPerMonth: 2000, trackedKeywords: 300, aiPrompts: 50, providerSpendAedPerMonth: 60, keywordLookupsPerDay: 1000, aiPromptRunsPerWeek: 2000 } as const;
export const REMINDER_DAYS = [75, 88] as const;   // days since redemption on which reminder emails go out
export const READ_ONLY_RETENTION_DAYS = 30;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // no I, O, 0, 1

export function generateLicenceKey(): string {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `DDSEO-${part()}-${part()}-${part()}`;
}

/** Uppercases and trims; returns null if the format is wrong. */
export function normalizeLicenceKey(input: string): string | null {
  const k = input.trim().toUpperCase();
  return /^DDSEO-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(k) ? k : null;
}

export const hashLicenceKey = (key: string, pepper: string): string => createHmac("sha256", pepper).update(key).digest("hex");

export interface LicenceRow { status: "unused" | "redeemed" | "revoked"; suspended: boolean; redeemed_at: Date | null; expires_at: Date | null }
export type LicenceState = "none" | "unused" | "active" | "suspended" | "revoked" | "expired";

/** Workspace is writable only when active. Expired workspaces are read-only; data is kept READ_ONLY_RETENTION_DAYS, then deleted with notice. */
export function licenceState(row: LicenceRow | null | undefined, now = new Date()): { state: LicenceState; daysLeft: number | null; deleteAfter: Date | null } {
  if (!row) return { state: "none", daysLeft: null, deleteAfter: null };
  if (row.status === "revoked") return { state: "revoked", daysLeft: null, deleteAfter: null };
  if (row.status === "unused" || !row.expires_at) return { state: "unused", daysLeft: null, deleteAfter: null };
  if (row.suspended) return { state: "suspended", daysLeft: null, deleteAfter: null };
  const ms = row.expires_at.getTime() - now.getTime();
  if (ms <= 0) return { state: "expired", daysLeft: 0, deleteAfter: new Date(row.expires_at.getTime() + READ_ONLY_RETENTION_DAYS * 86_400_000) };
  return { state: "active", daysLeft: Math.ceil(ms / 86_400_000), deleteAfter: null };
}

/** Which reminder (if any) is due: day 75 or 88 since redemption, plus expiry. Callers record sent reminders to stay idempotent. */
export function dueReminder(redeemedAt: Date, expiresAt: Date, now = new Date()): "day75" | "day88" | "expiry" | null {
  if (now >= expiresAt) return "expiry";
  const days = Math.floor((now.getTime() - redeemedAt.getTime()) / 86_400_000);
  return days >= 88 ? "day88" : days >= 75 ? "day75" : null;
}

/** Trial licence (owner request 2026-12-11): 7 x 24h of Growth limits, starting at email verification, enforced by the plan check at read time (no sweeper). */
export const TRIAL_DAYS = 7;
export const TRIAL_MS = TRIAL_DAYS * 86_400_000;
/** Consumer mail providers: one person can own many addresses there, so the "one trial per company domain" rule does not apply to them (the per-email rule still does). */
export const FREE_MAIL_DOMAINS = ["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "zoho.com", "yandex.com", "qq.com", "163.com"] as const;
/** Lowercased address without a "+tag" in the local part: a+1@x.com and a@x.com are the same person. */
export const normaliseTrialEmail = (email: string): string => { const [l = "", d = ""] = email.trim().toLowerCase().split("@"); return `${l.split("+")[0]}@${d}`; };
/** Company domain for the per-domain rule; null for free-mail providers. */
export const trialCompanyDomain = (email: string): string | null => { const d = email.trim().toLowerCase().split("@")[1] ?? ""; return d && !(FREE_MAIL_DOMAINS as readonly string[]).includes(d) ? d : null; };
export type TrialState = "active" | "expired" | "ended";
export interface TrialInfo { state: TrialState; startedAt: Date; endsAt: Date; /** whole days left, rounded up; 0 when over */ daysLeft: number; /** 1..7 while active */ day: number; /** show Upgrade / enter-key CTA (day 5 onward) */ cta: boolean }
export function trialState(c: { started_at: Date; ends_at: Date; ended_early_at: Date | null }, now = new Date()): TrialInfo {
  const ms = c.ends_at.getTime() - now.getTime();
  const state: TrialState = c.ended_early_at ? "ended" : ms <= 0 ? "expired" : "active";
  const daysLeft = state === "active" ? Math.ceil(ms / 86_400_000) : 0;
  const day = state === "active" ? Math.min(TRIAL_DAYS, Math.max(1, Math.floor((now.getTime() - c.started_at.getTime()) / 86_400_000) + 1)) : 0;
  return { state, startedAt: c.started_at, endsAt: c.ends_at, daysLeft, day, cta: state === "active" && day >= 5 };
}
