import { lp } from "./paths";

/** Auth pages a signed-in session must not see again (they show the form). */
export const SIGNED_IN_REDIRECT_PAGES = /^\/(sign-up|sign-in|forgot-password|reset-password)\/?$/;

/** Same-site path from ?next=, or null. Protocol-relative and off-list paths are refused. */
export function safeNext(raw: string | null | undefined): string | null {
  return raw && !raw.startsWith("//") && /^\/(ar\/)?[A-Za-z0-9_-][A-Za-z0-9_/?=&%.-]*$/.test(raw) ? raw : null;
}

/** Where a signed-in session on an auth page goes: the validated ?next=, else the dashboard (/ar/dashboard for Arabic). */
export function signedInTarget(locale: string, next: string | null | undefined): string {
  return safeNext(next) ?? `${lp(locale)}/dashboard`;
}
