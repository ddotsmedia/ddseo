/** Account notices shown in the single NoticeBar (pure, shared by server and client). One state wins; dismissal is per tab (sessionStorage). */
export type NoticeState = "emailUnverified" | "trialActive" | "trialEnded";
export type PlanNoticeInput = { tier: string; trial?: { state: string } | null; emailVerified?: boolean };

export function noticeState(p: PlanNoticeInput): NoticeState | null {
  if (p.trial?.state === "active") return "trialActive";
  if (p.tier !== "free") return null;
  if (p.trial) return "trialEnded";
  if (p.emailVerified === false) return "emailUnverified";
  return null;
}

export const noticeKey = (s: NoticeState): string => `ddseo:notice:${s}`;

/** Storage access never throws: private windows and blocked site data return null or throw. */
export function isDismissed(store: { getItem(k: string): string | null } | null | undefined, s: NoticeState): boolean {
  try { return store?.getItem(noticeKey(s)) === "1"; } catch { return false; }
}
export function markDismissed(store: { setItem(k: string, v: string): void } | null | undefined, s: NoticeState): void {
  try { store?.setItem(noticeKey(s), "1"); } catch { /* storage blocked: hidden for this render only */ }
}
