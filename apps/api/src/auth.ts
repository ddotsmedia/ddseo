import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import type pg from "pg";
import { sendMail } from "./mail.js";

/** Email/password + TOTP 2FA. Identity only; tenancy lives in memberships (RLS). */
export function createAuth(pool: pg.Pool) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET not set");
  return betterAuth({
    database: pool,
    secret: secret ?? "dev-only-secret-change-me-0123456789abcdef",
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3001",
    basePath: "/api/auth",
    trustedOrigins: (process.env.WEB_ORIGINS ?? "http://localhost:3010").split(","),
    emailAndPassword: { enabled: true, minPasswordLength: 10, requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION === "1" },
    // Verification mail goes through the outbox (Resend when RESEND_API_KEY is set). Required only when REQUIRE_EMAIL_VERIFICATION=1.
    emailVerification: { sendOnSignUp: process.env.REQUIRE_EMAIL_VERIFICATION === "1", autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => { await sendMail(pool, { to: user.email, kind: "verify_account", subject: "Confirm your DDSEO account", body: `Confirm your email to finish creating your account:

${url}` }); } },
    // Google sign-in appears only when the OAuth client is configured.
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? { socialProviders: { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } } } : {}),
    user: { modelName: "users", fields: { createdAt: "created_at" } },
    advanced: { database: { generateId: "uuid" } },
    plugins: [twoFactor({ issuer: "DDSEO" })],
  });
}
export type Auth = ReturnType<typeof createAuth>;
