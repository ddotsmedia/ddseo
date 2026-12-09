-- Additive: collected AI answers. Interface and model_api methods are separate series (never merged). Extraction is generated and user-correctable.
CREATE TABLE ai_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  cohort_id uuid NOT NULL REFERENCES prompt_cohorts(id),
  prompt_id uuid NOT NULL REFERENCES prompts(id),
  surface text NOT NULL CHECK (surface IN ('chatgpt','gemini','claude','perplexity','google_ai_mode')),
  method text NOT NULL CHECK (method IN ('ai_interface','ai_model_api')),
  status obs_status NOT NULL,
  cohort_version int NOT NULL,
  observed_at timestamptz NOT NULL,
  model text,
  answer_text text,
  citations jsonb NOT NULL DEFAULT '[]',
  extraction jsonb,            -- generated: { mentions: string[], mentionsBrand: boolean, citedDomains: string[], extractor: 'rules-v1' }
  corrected jsonb,             -- analyst override of extraction; wins when present
  corrected_by uuid REFERENCES users(id),
  provider_charge_ref text,
  is_demo boolean NOT NULL DEFAULT false,
  CHECK (status = 'ok' OR (answer_text IS NULL AND extraction IS NULL)),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id),
  FOREIGN KEY (org_id, cohort_id) REFERENCES prompt_cohorts (org_id, id),
  FOREIGN KEY (org_id, prompt_id) REFERENCES prompts (org_id, id)
);
CREATE INDEX ai_answers_cohort_idx ON ai_answers (cohort_id, surface, method, observed_at DESC);
ALTER TABLE ai_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_answers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ai_answers
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_answers TO ddseo_app;
