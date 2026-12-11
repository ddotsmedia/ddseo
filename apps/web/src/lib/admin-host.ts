/** Admin panel host gate. ADMIN_HOST unset = no gating (dev/test). Pure so it is unit-tested. Works on canonical (/admin, /ar/admin) and legacy (/en/admin) paths. */
export type GateResult = { action: "allow" } | { action: "notfound" } | { action: "redirect"; to: string };

/** Pages the admin host serves besides /admin: its own sign-in and password reset (host-only session). */
const ADMIN_HOST_OK = /^\/(sign-in|forgot-password|reset-password)\/?$/;
/** A newly added admin must reach Settings > Two-factor on this host (the admin API refuses everything until 2FA is on), so Settings is served here too, with a session. */
const ADMIN_HOST_SETTINGS = /^\/(dashboard\/)?settings\/?$/;

export const hostOf = (raw: string | null | undefined): string => (raw ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");

export function adminGate(pathname: string, rawHost: string | null | undefined, adminHost: string | undefined, hasSession = true, cookieLocale?: string): GateResult {
  const ah = (adminHost ?? "").trim().toLowerCase();
  if (!ah) return { action: "allow" };
  const onAdmin = hostOf(rawHost) === ah;
  const m = /^\/(en|ar)(\/.*)?$/.exec(pathname);
  const loc = m ? m[1]! : cookieLocale === "ar" ? "ar" : "en";
  const rest = m ? (m[2] ?? "") : pathname;
  const pre = loc === "ar" ? "/ar" : "";
  const isAdminPath = /^\/admin(\/|$)/.test(rest);
  if (!onAdmin) return isAdminPath ? { action: "notfound" } : { action: "allow" };
  if (pathname === "/" || pathname === "") return { action: "redirect", to: `${pre}/admin` };
  if (m && rest === "") return { action: "redirect", to: `${pre}/admin` };
  if (isAdminPath) return hasSession ? { action: "allow" } : { action: "redirect", to: `${pre}/sign-in` };
  // A signed-in admin on the admin host skips its sign-in page (a non-admin lands on the admin-only message, not a loop).
  if (hasSession && /^\/sign-in\/?$/.test(rest))return { action: "redirect", to: `${pre}/admin` };
  if (ADMIN_HOST_OK.test(rest)) return { action: "allow" };
  if (ADMIN_HOST_SETTINGS.test(rest)) return hasSession ? { action: "allow" } : { action: "redirect", to: `${pre}/sign-in` };
  return { action: "redirect", to: `${pre}/admin` };
}
