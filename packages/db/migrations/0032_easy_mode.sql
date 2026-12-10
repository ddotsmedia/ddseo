-- Easy mode (plan 2X). Additive only.
-- findings.resolved_at: when a finding was last resolved (drives "wins this week" and the progress tracker).
ALTER TABLE findings ADD COLUMN resolved_at timestamptz;
UPDATE findings SET resolved_at = now() WHERE state = 'resolved' AND resolved_at IS NULL;

-- Progress tracker: one point per completed crawl / page re-check (critical + high findings only).
CREATE TABLE progress_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  open_count int NOT NULL CHECK (open_count >= 0),
  resolved_count int NOT NULL CHECK (resolved_count >= 0),
  source text NOT NULL CHECK (source IN ('crawl','recheck')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX progress_snapshots_project_idx ON progress_snapshots (project_id, created_at);
ALTER TABLE progress_snapshots ENABLE ROW LEVEL SECURITY; ALTER TABLE progress_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON progress_snapshots USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON progress_snapshots TO ddseo_app;

-- Read-only share links for a project report. Only the token hash is stored.
CREATE TABLE report_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE report_shares ENABLE ROW LEVEL SECURITY; ALTER TABLE report_shares FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON report_shares USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, DELETE ON report_shares TO ddseo_app;
-- Lookup index for the public link (no tenant context exists there): hash -> org/project/expiry, nothing else.
CREATE TABLE report_share_index (
  token_hash text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  expires_at timestamptz NOT NULL
);
GRANT SELECT, INSERT, DELETE ON report_share_index TO ddseo_app;

-- Per-user settings (account-level, not tenant data; the API only ever reads/writes the signed-in user's row).
CREATE TABLE user_prefs (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  weekly_email boolean NOT NULL DEFAULT true,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON user_prefs TO ddseo_app;
