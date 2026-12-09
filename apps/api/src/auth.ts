import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import type pg from "pg";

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
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    user: { modelName: "users", fields: { createdAt: "created_at" } },
    advanced: { database: { generateId: "uuid" } },
    plugins: [twoFactor({ issuer: "DDSEO" })],
  });
}
export type Auth = ReturnType<typeof createAuth>;
