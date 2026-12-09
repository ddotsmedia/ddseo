-- Additive: owner-confirmed brand facts per project (source for accuracy checks and the JSON-LD / llms.txt publisher).
CREATE TABLE brand_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  facts jsonb NOT NULL,
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE brand_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON brand_facts
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON brand_facts TO ddseo_app;
