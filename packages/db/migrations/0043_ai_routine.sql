-- Complete suite chunk C7a (plan 2Z owner ideas): AI search routine ticks and owner-dated Search Console checks.
-- Manual ticks are labelled "marked" in the UI; automatic ticks are never stored (computed from observations).
CREATE TABLE ai_routine_ticks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  item_key text NOT NULL,
  ticked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ticked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, item_key),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE ai_routine_ticks ENABLE ROW LEVEL SECURITY; ALTER TABLE ai_routine_ticks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_routine_ticks USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_routine_ticks TO ddseo_app;

-- Owner-dated entries for what Search Console has no API for (manual actions, security issues). Owner-confirmed, never fetched.
CREATE TABLE search_console_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('manual_action','security_issue','sitemap_review','discover_review')),
  checked_on date NOT NULL,
  status text NOT NULL CHECK (status IN ('none','action_needed','resolved')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX search_console_checks_project_idx ON search_console_checks (project_id, kind, checked_on DESC);
ALTER TABLE search_console_checks ENABLE ROW LEVEL SECURITY; ALTER TABLE search_console_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON search_console_checks USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON search_console_checks TO ddseo_app;
