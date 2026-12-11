/** Admin panel host gate. ADMIN_HOST unset = no gating (dev/test). Pure so it is unit-tested. */
export type GateResult = { action: "allow" } | { action: "notfound" } | { action: "redirect"; to: string };

const ADMIN_PATH = /^\/((en|ar)\/)?admin(\/|$)/;
/** Pages the admin host serves besides /admin: its own sign-in and password reset (host-only session). */
const ADMIN_HOST_OK = /^\/(en|ar)\/(sign-in|forgot-password|reset-password)\/?$/;
/** A newly added admin must reach Settings > Two-factor on this host (the admin API refuses everything until 2FA is on), so Settings is served here too, with a session. */
const ADMIN_HOST_SETTINGS = /^\/(en|ar)\/settings\/?$/;

export const hostOf = (raw: string | null | undefined): string => (raw ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");

export function adminGate(pathname: string, rawHost: string | null | undefined, adminHost: string | undefined, hasSession = true, cookieLocale?: string): GateResult {
  const ah = (adminHost ?? "").trim().toLowerCase();
  if (!ah) return { action: "allow" };
  const onAdmin = hostOf(rawHost) === ah;
  const loc = cookieLocale === "ar" ? "ar" : "en";
  if (!onAdmin) return ADMIN_PATH.test(pathname) ? { action: "notfound" } : { action: "allow" };
  if (pathname === "/" || pathname === "") return { action: "redirect", to: `/${loc}/admin` };
  const m = /^\/(en|ar)(\/.*)?$/.exec(pathname);
  if (!m) return { action: "allow" };
  if (ADMIN_PATH.test(pathname)) return hasSession ? { action: "allow" } : { action: "redirect", to: `/${m[1]}/sign-in` };
  if (ADMIN_HOST_OK.test(pathname)) return { action: "allow" };
  if (ADMIN_HOST_SETTINGS.test(pathname)) return hasSession ? { action: "allow" } : { action: "redirect", to: `/${m[1]}/sign-in` };
  return { action: "redirect", to: `/${m[1]}/admin` };
}
