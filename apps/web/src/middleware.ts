import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { PUBLIC } from "./lib/public-routes";
import { adminGate } from "./lib/admin-host";
import { legacyRedirect, lp } from "./lib/paths";

const intl = createMiddleware(routing);
const SESSION = ["better-auth.session_token", "__Secure-better-auth.session_token"];

/** Signed-out visitors may open the public site and sign-in; /dashboard/* sends them to sign-in with `next`. Legacy URLs (/en/..., flat app routes, /welcome) get one 301 to the clean URL. The API validates the session itself. */
export default function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Redirects keep the public origin (https + host from the proxy headers), so a legacy URL is exactly one hop.
  const fh = req.headers.get("x-forwarded-host") ?? req.headers.get("host"), fp = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const base = fh ? `${fp ?? req.nextUrl.protocol.replace(":", "")}://${fh.split(",")[0]!.trim()}` : req.url;
  const signedIn = SESSION.some((n) => req.cookies.has(n));
  // Admin panel lives only on ADMIN_HOST (unset in dev = no gating). Host-only session cookie: the main site session never reaches the admin host.
  const gate = adminGate(pathname, req.headers.get("x-forwarded-host") ?? req.headers.get("host"), process.env.ADMIN_HOST, signedIn, req.cookies.get("NEXT_LOCALE")?.value);
  if (gate.action === "notfound") return new NextResponse(null, { status: 404 });
  if (gate.action === "redirect") return NextResponse.redirect(new URL(gate.to, base));
  const legacy = legacyRedirect(pathname);
  if (legacy) return NextResponse.redirect(new URL(legacy + search, base), 301);
  const m = /^\/ar(\/.*)?$/.exec(pathname);
  const rest = m ? (m[1] ?? "") : pathname;
  if (!signedIn && /^\/(dashboard|admin)(\/|$)/.test(rest) && !PUBLIC.test(rest)) {
    return NextResponse.redirect(new URL(`${lp(m ? "ar" : "en")}/sign-in?next=${encodeURIComponent(pathname + search)}`, base));
  }
  return intl(req);
}

export const config = {
  // Everything except the API, Next internals, files with an extension (sitemap.xml, robots.txt, icons, sw.js) and the OG image route.
  matcher: ["/((?!api/|_next|_vercel|opengraph-image|.*\\..*).*)"],
};
