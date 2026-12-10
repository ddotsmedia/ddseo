import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { adminGate } from "./lib/admin-host";

const intl = createMiddleware(routing);
const SESSION = ["better-auth.session_token", "__Secure-better-auth.session_token"];
/** Pages anyone can open without signing in (public site, free tools, licence request). */
const PUBLIC = /^\/(welcome|product\/[a-z-]+|methodology|compare|old-vs-new-seo|legal\/[a-z-]+|free-audit|free-ai-check|request-licence(\/(verify|status))?|tour|pricing|shared\/[A-Za-z0-9_-]{20,64}|sign-in|sign-up|forgot-password|reset-password)\/?$/;

/** Signed-out visitors may open the public site and sign-in; any other page sends them to the public home (which links to sign-in). The API validates the session itself. */
export default function middleware(req: NextRequest) {
  // Admin panel lives only on ADMIN_HOST (unset in dev = no gating). Host-only session cookie: the main site session never reaches the admin host.
  const gate = adminGate(req.nextUrl.pathname, req.headers.get("x-forwarded-host") ?? req.headers.get("host"), process.env.ADMIN_HOST, SESSION.some((n) => req.cookies.has(n)), req.cookies.get("NEXT_LOCALE")?.value);
  if (gate.action === "notfound") return new NextResponse(null, { status: 404 });
  if (gate.action === "redirect") return NextResponse.redirect(new URL(gate.to, req.url));
  const m = /^\/(en|ar)(\/.*)?$/.exec(req.nextUrl.pathname);
  if (m && !SESSION.some((n) => req.cookies.has(n)) && !PUBLIC.test(m[2] ?? "")) {
    return NextResponse.redirect(new URL(`/${m[1]}/welcome`, req.url));
  }
  return intl(req);
}

export const config = {
  matcher: ["/", "/admin/:path*", "/(en|ar)/:path*"],
};
