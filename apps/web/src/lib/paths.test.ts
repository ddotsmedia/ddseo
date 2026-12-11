import { describe, it, expect } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { APP_ROUTES, appPath, home, legacyRedirect, lp, stripDash } from "./paths";
import { PUBLIC } from "./public-routes";

/** Old URL -> its one clean URL (301). Table-driven: add a row for every moved page. */
const TABLE: [string, string | null][] = [
  ["/en", "/"], ["/en/", "/"], ["/welcome", "/"], ["/en/welcome", "/"], ["/ar/welcome", "/ar"],
  ["/en/keywords", "/dashboard/keywords"], ["/keywords", "/dashboard/keywords"], ["/ar/keywords", "/ar/dashboard/keywords"],
  ["/en/geo/prompts", "/dashboard/geo/prompts"], ["/en/findings/abc", "/dashboard/findings/abc"], ["/ar/site-health", "/ar/dashboard/site-health"],
  ["/en/settings", "/dashboard/settings"], ["/en/onboarding", "/dashboard/onboarding"], ["/en/plan", "/dashboard/plan"], ["/en/reports/monthly", "/dashboard/reports/monthly"],
  ["/en/pricing", "/pricing"], ["/en/free-audit", "/free-audit"], ["/en/legal/terms", "/legal/terms"], ["/en/sign-in", "/sign-in"], ["/en/accept-invite", "/accept-invite"], ["/en/shared/abc", "/shared/abc"],
  ["/en/admin", "/admin"], ["/en/admin/users/1", "/admin/users/1"],
  ["/ar/pricing", null], ["/ar", null], ["/ar/sign-in", null], ["/ar/admin", null], ["/", null], ["/pricing", null], ["/dashboard", null], ["/dashboard/keywords", null], ["/ar/dashboard/keywords", null], ["/admin", null],
];

describe("legacy URL redirects (clean URLs)", () => {
  it.each(TABLE)("%s -> %s", (from, to) => { expect(legacyRedirect(from)).toBe(to); });

  it("every app route has a redirect from /en/<seg>, /<seg> and /ar/<seg>", () => {
    for (const s of APP_ROUTES) {
      expect(legacyRedirect(`/en/${s}`), s).toBe(`/dashboard/${s}`);
      expect(legacyRedirect(`/${s}`), s).toBe(`/dashboard/${s}`);
      expect(legacyRedirect(`/ar/${s}`), s).toBe(`/ar/dashboard/${s}`);
    }
  });

  it("every page folder under (app)/dashboard is in APP_ROUTES, and none of the public/auth/admin ones are", () => {
    const base = join(__dirname, "../app/[locale]/(app)/dashboard");
    const dirs = readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory());
    for (const d of dirs) expect(APP_ROUTES, d).toContain(d);
    for (const s of ["sign-in", "sign-up", "forgot-password", "reset-password", "admin", "welcome", "dashboard"]) expect(APP_ROUTES).not.toContain(s);
  });

  it("no chains and no loops: a redirect target is canonical (a second pass returns null)", () => {
    const sources = [...TABLE.map(([f]) => f), ...APP_ROUTES.flatMap((s) => [`/en/${s}/x`, `/${s}`, `/ar/${s}`]), "/en/admin/queues", "/en/tools/seo-checker", "/en/product/seo"];
    for (const f of sources) { const t = legacyRedirect(f); if (t) expect(legacyRedirect(t), `${f} -> ${t}`).toBeNull(); }
  });

  it("canonical clean paths are never redirected", () => {
    for (const p of ["/", "/ar", "/dashboard", "/ar/dashboard", "/methodology", "/ar/methodology", "/free-ai-check", "/request-licence", "/old-vs-new-seo", "/admin", "/ar/admin"]) expect(legacyRedirect(p), p).toBeNull();
  });

  it("link helpers", () => {
    expect(lp("en")).toBe(""); expect(lp("ar")).toBe("/ar"); expect(home("en")).toBe("/"); expect(home("ar")).toBe("/ar");
    expect(appPath("en", "/")).toBe("/dashboard"); expect(appPath("ar", "/keywords")).toBe("/ar/dashboard/keywords");
    expect(stripDash("/ar/dashboard/keywords")).toBe("/keywords"); expect(stripDash("/dashboard")).toBe("/"); expect(stripDash("/en/keywords")).toBe("/keywords");
  });

  it("public pages, home and auth pages are public; the dashboard is not", () => {
    for (const p of ["/", "/methodology", "/free-audit", "/sign-in", "/sign-up", "/request-licence", "/accept-invite"]) expect(PUBLIC.test(p), p).toBe(true);
    expect(PUBLIC.test("/dashboard")).toBe(false); expect(PUBLIC.test("/dashboard/keywords")).toBe(false); expect(PUBLIC.test("/welcome")).toBe(false);
  });
});
