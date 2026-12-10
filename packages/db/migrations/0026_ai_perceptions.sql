-- Additive: how an AI answer describes the brand (class "generated"; every descriptor is a verbatim phrase from the stored answer).
CREATE TABLE ai_perceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  answer_id uuid NOT NULL,
  perception jsonb NOT NULL,
  model text NOT NULL,
  version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (answer_id, version),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id),
  FOREIGN KEY (org_id, answer_id) REFERENCES ai_answers (org_id, id)
);
ALTER TABLE ai_perceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_perceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_perceptions
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT ON ai_perceptions TO ddseo_app;
