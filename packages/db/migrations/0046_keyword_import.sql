-- CSV keyword import (keywords,volume,difficulty,cpc). Additive only.
-- Missing volume/difficulty/cpc are NULL, never 0. Only accepted rows are stored (status ok|no_data).
CREATE TABLE keyword_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  filename text,
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),   -- data rows in the file, accepted or not
  status text NOT NULL CHECK (status IN ('queued','ok','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE TABLE keyword_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  import_id uuid NOT NULL,
  keyword text NOT NULL CHECK (char_length(keyword) BETWEEN 1 AND 200),
  volume integer CHECK (volume IS NULL OR volume >= 0),
  difficulty integer CHECK (difficulty IS NULL OR difficulty BETWEEN 0 AND 100),
  cpc numeric CHECK (cpc IS NULL OR cpc >= 0),
  info_class text NOT NULL DEFAULT 'connected',
  source text NOT NULL DEFAULT 'csv',
  method text NOT NULL DEFAULT 'user_upload',
  status text NOT NULL CHECK (status IN ('ok','no_data','invalid')),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, import_id) REFERENCES keyword_imports (org_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keyword_imports','keyword_import_rows']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ddseo_app', t);
  END LOOP;
END $$;
