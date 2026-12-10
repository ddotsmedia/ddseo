-- Additive: page-group split tests and AEO/GEO experiments. Results are computed on read from stored observations and labelled evidence, not proof.
CREATE TABLE experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('seo_page_group','aeo_geo_prompts')),
  metric text NOT NULL CHECK (metric IN ('gsc_clicks','ai_mention_rate')),
  hypothesis text,
  template_key text,
  test_items text[] NOT NULL,
  control_items text[] NOT NULL,
  started_on date NOT NULL,
  min_days int NOT NULL DEFAULT 14,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','concluded','cancelled')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE experiments ENABLE ROW LEVEL SECURITY; ALTER TABLE experiments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON experiments USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON experiments TO ddseo_app;
