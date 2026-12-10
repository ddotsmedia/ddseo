-- Additive: stored AI-action outputs (class "generated"). The input used is kept next to the output so every result links to its evidence.
CREATE TABLE ai_outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('long_tail','serp_angles')),
  subject text,                                   -- keyword for serp_angles
  input jsonb NOT NULL,
  output jsonb NOT NULL,
  model text NOT NULL,
  version text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE ai_outputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_outputs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_outputs
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON ai_outputs TO ddseo_app;
