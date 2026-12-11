-- Keyword explorer, domain overview, keyword gap (plan 2Z K1-K3). Additive only.
-- Provider contracts: Labs metrics are estimates; display + report + export of the user's own saved lists (owner asked for CSV).
INSERT INTO provider_contracts (provider, endpoint, markets, price_unit, unit_price_usd, retention_days, attribution, allowed_outputs) VALUES
 ('dataforseo','labs_keyword_ideas','{*}','request',0.0115,90,'Data: DataForSEO Labs','{display,report,export}'),
 ('dataforseo','labs_ranked_keywords','{*}','request',0.0112,90,'Data: DataForSEO Labs','{display,report,export}'),
 ('dataforseo','labs_competitors','{*}','request',0.0111,90,'Data: DataForSEO Labs','{display,report}')
ON CONFLICT DO NOTHING;

CREATE TABLE keyword_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  market text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, name),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE TABLE keyword_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  list_id uuid NOT NULL REFERENCES keyword_lists(id) ON DELETE CASCADE,
  keyword text NOT NULL CHECK (char_length(keyword) BETWEEN 1 AND 200),
  volume integer,                                    -- provider estimates at save time; null = not known (never 0)
  kd integer,
  intent text,
  cpc numeric,
  info_class text NOT NULL DEFAULT 'estimated',
  source text NOT NULL DEFAULT 'dataforseo',
  is_demo boolean NOT NULL DEFAULT false,            -- saved from recorded sample data
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (list_id, keyword),
  FOREIGN KEY (org_id, list_id) REFERENCES keyword_lists (org_id, id) ON DELETE CASCADE
);
CREATE TABLE explorer_queries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('explore','domain','gap')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  params jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keyword_lists','keyword_list_items','explorer_queries']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ddseo_app', t);
  END LOOP;
END $$;
