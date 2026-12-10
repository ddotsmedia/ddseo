import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);
const SESSION = ["better-auth.session_token", "__Secure-better-auth.session_token"];
/** Pages anyone can open without signing in (public site, free tools, licence request). */
const PUBLIC = /^\/(welcome|product\/[a-z-]+|methodology|compare|old-vs-new-seo|legal\/[a-z-]+|free-audit|free-ai-check|request-licence(\/verify)?|sign-in|forgot-password|reset-password)\/?$/;

/** Signed-out visitors may open the public site and sign-in; any other page sends them to the public home (which links to sign-in). The API validates the session itself. */
export default function middleware(req: NextRequest) {
  const m = /^\/(en|ar)(\/.*)?$/.exec(req.nextUrl.pathname);
  if (m && !SESSION.some((n) => req.cookies.has(n)) && !PUBLIC.test(m[2] ?? "")) {
    return NextResponse.redirect(new URL(`/${m[1]}/welcome`, req.url));
  }
  return intl(req);
}

export const config = {
  matcher: ["/", "/(en|ar)/:path*"],
};
