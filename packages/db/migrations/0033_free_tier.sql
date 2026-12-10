-- Free tier + onboarding (plan 3A). Additive only.
-- Rolling daily/weekly usage (keyword lookups, AI prompt checks). Tenant table: RLS + composite-FK-safe (no cross-table FK besides org).
CREATE TABLE usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  kind text NOT NULL CHECK (kind IN ('keywordLookup','aiPromptRun')),
  units int NOT NULL CHECK (units > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE INDEX usage_events_org_kind_idx ON usage_events (org_id, kind, created_at DESC);
ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY; ALTER TABLE usage_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON usage_events USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON usage_events TO ddseo_app;

-- Site verification (unlocks a larger free crawl): GSC connected, DNS TXT or meta tag.
ALTER TABLE projects ADD COLUMN verify_token text, ADD COLUMN verified_at timestamptz, ADD COLUMN verified_method text CHECK (verified_method IN ('gsc','dns','meta'));
