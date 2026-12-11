/** URL scheme (clean URLs, RUN.md): English is unprefixed, Arabic lives under /ar, the signed-in app under /dashboard. Pure: used by middleware, links and tests. */
export const lp = (l: string): string => (l === "ar" ? "/ar" : "");
export const home = (l: string): string => (l === "ar" ? "/ar" : "/");
/** Locale-less path as the app sees it: drops a leading /ar (or legacy /en) and the /dashboard segment. "" and "/" -> "/". */
export const stripLocale = (p: string): string => p.replace(/^\/(en|ar)(?=\/|$)/, "").replace(/\/$/, "") || "/";
export const stripDash = (p: string): string => stripLocale(p).replace(/^\/dashboard(?=\/|$)/, "").replace(/\/$/, "") || "/";

/** First path segments of the signed-in app. Before the clean-URL move these lived at /en/<seg>; now at /dashboard/<seg>. */
export const APP_ROUTES: readonly string[] = [
  "actions", "aeo", "agency", "agency-issues", "ai-actions", "analytics", "backlinks", "behaviour", "board", "brand", "brand-voice", "changes", "citation-opportunities", "competitor-watch", "content", "content-check", "diag", "domain-overview",
  "experiments", "findings", "geo", "guide", "ai-routine", "integrations", "keyword-explorer", "keyword-gap", "keyword-lists", "keyword-map", "keywords", "kpis", "licence", "local", "logs", "merge-planner", "migration", "modules", "monitor", "onboarding",
  "opportunities", "plan", "platform-presence", "projects", "prompt-research", "proof", "quick-wins", "rank-tracker", "referral", "rendering", "reports", "reputation", "roadmap", "search-console-reports", "search-visibility", "settings", "setup", "site-health", "team", "where-you-appear", "client-audit", "fixes", "redirects",
];
const APP = new Set(APP_ROUTES);

/** Permanent-redirect target for a legacy URL (old /en/... , /ar/<app page>, flat /<app page>, /welcome), or null when the path is already canonical. One hop, never a loop. */
export function legacyRedirect(pathname: string): string | null {
  const m = /^\/(en|ar)(\/.*)?$/.exec(pathname);
  const loc = m ? m[1]! : "en";
  const rest = ((m ? m[2] : pathname) ?? "").replace(/\/+$/, "");
  const seg = rest.split("/")[1] ?? "";
  const pre = lp(loc);
  if (rest === "") return m && loc === "en" ? "/" : null;
  if (rest === "/welcome") return home(loc);
  if (APP.has(seg)) return `${pre}/dashboard${rest}`;
  if (m && loc === "en") return rest;
  return null;
}

/** Link to a signed-in app page by its dashboard-relative path ("/keywords", "/" = Overview). */
export const appPath = (l: string, p: string): string => `${lp(l)}/dashboard${p === "/" ? "" : p}`;
