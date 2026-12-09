-- Better Auth tables (identity is global, not tenant data: no org_id/RLS). Column names match Better Auth defaults.
-- Tenancy stays in memberships (RLS). users is shared with Better Auth (modelName "users").
ALTER TABLE users
  ADD COLUMN "emailVerified" boolean NOT NULL DEFAULT false,
  ADD COLUMN image text,
  ADD COLUMN "updatedAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN "twoFactorEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "expiresAt" timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX session_user_idx ON session ("userId");

CREATE TABLE account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_user_idx ON account ("userId");

CREATE TABLE verification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  value text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_identifier_idx ON verification (identifier);

CREATE TABLE "twoFactor" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret text NOT NULL,
  "backupCodes" text NOT NULL,
  "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verified boolean DEFAULT true,
  "failedVerificationCount" integer DEFAULT 0,
  "lockedUntil" timestamptz
);
CREATE INDEX twofactor_user_idx ON "twoFactor" ("userId");

GRANT SELECT, INSERT, UPDATE, DELETE ON session, account, verification, "twoFactor" TO ddseo_app;

-- A user may list their own memberships/orgs without a tenant context (read-only, keyed on app.user_id set by the API).
CREATE POLICY own_memberships_read ON memberships FOR SELECT
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY own_orgs_read ON organisations FOR SELECT
  USING (id IN (SELECT org_id FROM memberships WHERE user_id = nullif(current_setting('app.user_id', true), '')::uuid));
