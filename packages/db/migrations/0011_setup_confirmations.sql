-- Additive: owner confirmations for setup items Google does not expose via API (manual actions, security issues, sitemap submission).
CREATE TABLE setup_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  item text NOT NULL CHECK (item IN ('manual_actions','security_issues','sitemap_submitted')),
  confirmed_by uuid NOT NULL REFERENCES users(id),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  note text,
  UNIQUE (project_id, item),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE setup_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE setup_confirmations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON setup_confirmations
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON setup_confirmations TO ddseo_app;
