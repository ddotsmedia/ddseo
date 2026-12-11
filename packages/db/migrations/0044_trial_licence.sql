-- Complete suite chunk C7c: trial licence (owner request 2026-12-11).
-- trial_claims is global (identity-level uniqueness: one trial per normalised email and per company domain; kept after the user is deleted).
-- workspace_trials binds a claim to the workspace it applies to (tenant table, RLS). Expiry is computed from ends_at at read time; nothing sweeps.
CREATE TABLE trial_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  email_norm text NOT NULL UNIQUE,
  company_domain text,
  started_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  ended_early_at timestamptz,
  extended_days integer NOT NULL DEFAULT 0 CHECK (extended_days >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > started_at)
);
CREATE UNIQUE INDEX trial_claims_domain_uniq ON trial_claims (company_domain) WHERE company_domain IS NOT NULL;
GRANT SELECT, INSERT, UPDATE ON trial_claims TO ddseo_app;

CREATE TABLE workspace_trials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  claim_id uuid NOT NULL UNIQUE REFERENCES trial_claims(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id),
  UNIQUE (org_id, id)
);
ALTER TABLE workspace_trials ENABLE ROW LEVEL SECURITY; ALTER TABLE workspace_trials FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON workspace_trials USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON workspace_trials TO ddseo_app;
