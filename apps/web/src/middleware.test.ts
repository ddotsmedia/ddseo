import { describe, it, expect, vi } from "vitest";

// next-intl is not under test here (it rewrites/negotiates the locale); only our own gating and redirects are.
vi.mock("next-intl/middleware", () => ({ default: () => () => new Response(null, { status: 200 }) }));
import { NextRequest } from "next/server";
import middleware, { config } from "./middleware";

const req = (path: string, cookie?: string, host = "ddotsseo.com") => new NextRequest(`https://${host}${path}`, { headers: cookie ? { cookie, host } : { host } });
const SESSION = "better-auth.session_token=abc";

describe("middleware: legacy redirects, gating, matcher", () => {
  it("301s legacy URLs to the clean URL, keeping the query", () => {
    for (const [from, to] of [["/welcome", "/"], ["/en", "/"], ["/en/pricing?x=1", "/pricing?x=1"], ["/en/keywords", "/dashboard/keywords"], ["/ar/keywords", "/ar/dashboard/keywords"], ["/keywords", "/dashboard/keywords"], ["/ar/welcome", "/ar"]] as [string, string][]) {
      const r = middleware(req(from));
      expect(r.status, from).toBe(301);
      const u = new URL(r.headers.get("location")!); expect(u.pathname + u.search, from).toBe(to);
    }
  });
  it("signed-out /dashboard/* goes to sign-in with next (one hop); signed-in passes", () => {
    const r = middleware(req("/dashboard/keywords?x=1"));
    const u = new URL(r.headers.get("location")!);
    expect(r.status).toBeGreaterThanOrEqual(300); expect(u.pathname).toBe("/sign-in"); expect(u.searchParams.get("next")).toBe("/dashboard/keywords?x=1");
    expect(new URL(middleware(req("/ar/dashboard")).headers.get("location")!).pathname).toBe("/ar/sign-in");
    expect(middleware(req("/dashboard/keywords", SESSION)).headers.get("location")).toBeNull();
    expect(new URL(middleware(req("/admin")).headers.get("location")!).pathname).toBe("/sign-in");
  });
  it("public pages, home and sign-in are not redirected", () => {
    for (const p of ["/", "/ar", "/pricing", "/ar/pricing", "/sign-in", "/methodology", "/accept-invite"]) { const r = middleware(req(p)); expect(r.status, p).not.toBe(301); expect(r.headers.get("location"), p).toBeNull(); }
  });
  it("matcher covers pages but not the API, Next internals, files or the OG image", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/", "/pricing", "/ar/dashboard/keywords", "/dashboard/diag", "/api-docs", "/ar/api-docs"]) expect(re.test(p), p).toBe(true);
    for (const p of ["/api/orgs", "/_next/static/a.js", "/sitemap.xml", "/robots.txt", "/sw.js", "/icons/icon-192.png", "/opengraph-image"]) expect(re.test(p), p).toBe(false);
  });
});
