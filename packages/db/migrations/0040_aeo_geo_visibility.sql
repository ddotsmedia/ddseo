-- AEO / GEO / visibility suite (plan 2Z A1, G1, G2, S1, S4, S5). Additive only.
-- G1: prompt lists per topic with their own schedule (the scheduler and the free-tier rate limit still apply).
ALTER TABLE prompt_cohorts
  ADD COLUMN topic text CHECK (topic IS NULL OR char_length(topic) BETWEEN 1 AND 120),
  ADD COLUMN schedule text NOT NULL DEFAULT 'daily' CHECK (schedule IN ('off','daily','weekly'));

-- S4: platform presence you confirmed (the checklist also reads the site's own sameAs links). Info only: DDSEO never posts to or manages accounts.
CREATE TABLE platform_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  platform text NOT NULL CHECK (platform IN ('website','google_business_profile','bing_places','youtube','linkedin','instagram','facebook','x','tiktok','wikidata')),
  profile_url text CHECK (profile_url IS NULL OR char_length(profile_url) <= 500),
  found boolean,                                            -- null = not answered yet (unknown)
  name_ok boolean,
  description_ok boolean,
  last_activity date,                                       -- only where the platform shows it publicly; entered by the user
  checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, platform),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);

-- G2: where you are in the outreach to a domain that AI answers cite.
CREATE TABLE citation_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  domain text NOT NULL CHECK (char_length(domain) BETWEEN 3 AND 253),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','won','skipped')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, domain),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_presence','citation_outreach']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ddseo_app', t);
  END LOOP;
END $$;
