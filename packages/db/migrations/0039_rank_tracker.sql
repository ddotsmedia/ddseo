-- Rank tracker upgrades (plan 2Z K4/K5/S3). Additive only.
ALTER TABLE keyword_sets
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN country text,                                  -- null = the project's first market
  ADD COLUMN city text,                                     -- optional local SERP (city name)
  ADD COLUMN devices text[] NOT NULL DEFAULT '{desktop}' CHECK (devices <@ ARRAY['desktop','mobile'] AND cardinality(devices) >= 1),
  ADD COLUMN engine text NOT NULL DEFAULT 'google' CHECK (engine IN ('google','bing','yahoo','yandex','baidu','youtube')),
  ADD COLUMN depth integer NOT NULL DEFAULT 10 CHECK (depth IN (10,20,50,100)),
  ADD COLUMN schedule text NOT NULL DEFAULT 'daily' CHECK (schedule IN ('off','daily','weekly')),
  ADD COLUMN youtube_channel text;                          -- YouTube sets: the channel name that counts as "you"

CREATE TABLE keyword_page_map (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  keyword text NOT NULL CHECK (char_length(keyword) BETWEEN 1 AND 200),
  page_url text NOT NULL CHECK (char_length(page_url) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, keyword),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keyword_page_map']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ddseo_app', t);
  END LOOP;
END $$;

-- YouTube + other engines use the same per-call price class; contracts for display/report only (no raw rows exported).
INSERT INTO provider_contracts (provider, endpoint, markets, price_unit, unit_price_usd, retention_days, attribution, allowed_outputs) VALUES
 ('dataforseo','serp_bing','{*}','request',0.0006,365,'Data: DataForSEO','{display,report}'),
 ('dataforseo','serp_yahoo','{*}','request',0.0006,365,'Data: DataForSEO','{display,report}'),
 ('dataforseo','serp_yandex','{*}','request',0.0006,365,'Data: DataForSEO','{display,report}'),
 ('dataforseo','serp_baidu','{*}','request',0.0006,365,'Data: DataForSEO','{display,report}'),
 ('dataforseo','serp_youtube','{*}','request',0.0006,365,'Data: DataForSEO','{display,report}')
ON CONFLICT DO NOTHING;
