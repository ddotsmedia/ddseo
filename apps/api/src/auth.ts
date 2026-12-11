import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import type pg from "pg";
import { sendMail } from "./mail.js";
import { isSmokeRequest } from "./ratelimit.js";
import { getSetting, isAdminEmail } from "./admin.service.js";
import { startTrial } from "./trial.js";

/** Email/password + TOTP 2FA. Identity only; tenancy lives in memberships (RLS). */
export function createAuth(pool: pg.Pool) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET not set");
  return betterAuth({
    database: pool,
    secret: secret ?? "dev-only-secret-change-me-0123456789abcdef",
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3001",
    basePath: "/api/auth",
    // ADMIN_HOST (e.g. admin.ddotsseo.com) is its own trusted origin. No cookie domain is set anywhere: sessions are host-only, so the main site and admin host never share a session.
    trustedOrigins: [...(process.env.WEB_ORIGINS ?? "http://localhost:3010").split(","), ...(process.env.ADMIN_HOST ? [`https://${process.env.ADMIN_HOST}`] : [])],
    emailAndPassword: { enabled: true, minPasswordLength: 10, requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION === "1",
      // Reset links go through the outbox like every other email (also used by the admin "force password reset").
      sendResetPassword: async ({ user, url }) => { await sendMail(pool, { to: user.email, kind: "password_reset", subject: "Reset your DDSEO password", body: `Open this link to choose a new password (valid 1 hour):

${url}

If you did not ask for this, ignore this email.` }); } },
    // Admin switches: sign-up can be closed; disabled users cannot start a session.
    hooks: { before: createAuthMiddleware(async (ctx) => {
      // Admin host safety until email (Resend) is configured: only addresses in the admins table may sign up or sign in there. One generic answer, so it reveals nothing about which accounts exist.
      if ((ctx.path === "/sign-up/email" || ctx.path === "/sign-in/email") && process.env.ADMIN_HOST && !process.env.RESEND_API_KEY) {
        const h = String(ctx.headers?.get("x-forwarded-host") ?? ctx.headers?.get("host") ?? "").split(",")[0]!.trim().toLowerCase().replace(/:d+$/, "");
        if (h === process.env.ADMIN_HOST.trim().toLowerCase() && !(await isAdminEmail(pool, String((ctx.body as { email?: unknown } | undefined)?.email ?? "")).catch(() => false))) throw new APIError("UNAUTHORIZED", { message: "Invalid email or password." });
      }
      if (ctx.path === "/sign-up/email" && !(await getSetting(pool, "signup_open").catch(() => true))) throw new APIError("FORBIDDEN", { message: "Sign-up is closed right now." });
    }) },
    databaseHooks: { session: { create: { before: async (session) => {
      const u = (await pool.query("SELECT disabled_at FROM users WHERE id = $1", [session.userId])).rows[0];
      return u?.disabled_at ? false : { data: session };
    } } } },
    // Verification mail goes through the outbox (Resend when RESEND_API_KEY is set; without it the message waits in the outbox as no_provider and the dev link is shown by POST /api/account/verify-email). Sign-in is gated on it only when REQUIRE_EMAIL_VERIFICATION=1; the 7-day trial always requires it.
    emailVerification: { sendOnSignUp: true, autoSignInAfterVerification: true,
      // the trial starts at verification, not at sign-up
      afterEmailVerification: async (user) => { await startTrial(pool, user.id).catch(() => {}); },
      sendVerificationEmail: async ({ user, url }) => { await sendMail(pool, { to: user.email, kind: "verify_account", subject: "Confirm your DDSEO account", body: `Confirm your email to finish creating your account:

${url}` }); } },
    // Google sign-in appears only when the OAuth client is configured.
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? { socialProviders: { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } } } : {}),
    user: { modelName: "users", fields: { createdAt: "created_at" } },
    // Normal users keep real limits (sign-in keeps the strict default). Session reads are not a guessing surface and the web app calls them on every page, so they are exempt; the rest gets a roomier window. The post-deploy smoke (x-smoke-token = SMOKE_TOKEN, a secret in GitHub + server env) is exempt.
    rateLimit: { window: 60, max: 300, customRules: {
      "/get-session": false,
      "/**": (req: Request, cur: { window: number; max: number }) => (isSmokeRequest(req.headers) ? false : cur),
    } },
    advanced: { database: { generateId: "uuid" } },
    plugins: [twoFactor({ issuer: "DDSEO" })],
  });
}
export type Auth = ReturnType<typeof createAuth>;
