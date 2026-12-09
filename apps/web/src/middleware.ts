import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);
const SESSION = ["better-auth.session_token", "__Secure-better-auth.session_token"];

/** Signed-out visitors go to /[locale]/sign-in. This only checks the cookie exists; the API validates the session. */
export default function middleware(req: NextRequest) {
  const m = /^\/(en|ar)(\/.*)?$/.exec(req.nextUrl.pathname);
  if (m && !m[2]?.startsWith("/sign-in") && !SESSION.some((n) => req.cookies.has(n))) {
    return NextResponse.redirect(new URL(`/${m[1]}/sign-in`, req.url));
  }
  return intl(req);
}

export const config = {
  matcher: ["/", "/(en|ar)/:path*"],
};
