-- Post-launch P2 (plan 2T). Additive only.
-- Helper: every tenant table below gets RLS (org_id = app.org_id) like the 0036 tables.

-- ---------------------------------------------------------------- Site change monitor + uptime
CREATE TABLE site_monitors (
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  enabled boolean NOT NULL DEFAULT true,
  uptime_on boolean NOT NULL DEFAULT true,
  extra_pages jsonb NOT NULL DEFAULT '[]',          -- own-host URLs the owner pinned
  snapshot jsonb NOT NULL DEFAULT '{}',             -- url -> last PageSnapshot
  notified jsonb NOT NULL DEFAULT '{}',             -- last expiry level already announced (ssl / domain)
  ssl_expires_at timestamptz,
  domain_expires_at timestamptz,
  last_daily_at timestamptz,
  last_uptime_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE TABLE monitor_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  url text NOT NULL,
  kind text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical','high','medium','low')),
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX monitor_events_project_idx ON monitor_events (project_id, created_at DESC);
CREATE TABLE uptime_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  checked_at timestamptz NOT NULL DEFAULT now(),
  status int,                                        -- null = no HTTP answer (timeout, DNS, TLS)
  ms int,
  ok boolean NOT NULL,
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX uptime_checks_project_idx ON uptime_checks (project_id, checked_at DESC);

-- Which projects/endpoints the background sweeps must visit (no tenant context exists there). Lookup only, nothing sensitive.
CREATE TABLE sweep_index (
  kind text NOT NULL CHECK (kind IN ('monitor','integration','sheet','competitors')),
  ref_id uuid NOT NULL,
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid,
  PRIMARY KEY (kind, ref_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON sweep_index TO ddseo_app;

-- ---------------------------------------------------------------- Actions board (kanban) on the existing actions table
ALTER TABLE actions DROP CONSTRAINT IF EXISTS actions_technical_status_check;
ALTER TABLE actions ADD CONSTRAINT actions_technical_status_check CHECK (technical_status IN ('todo','in_progress','awaiting_verification','verified','failed_verification','done'));  -- 'done' = closed by hand (cards without a finding); only a re-crawl produces 'verified'
ALTER TABLE actions ADD COLUMN notes text, ADD COLUMN done_at timestamptz;

-- ---------------------------------------------------------------- Integrations: outgoing webhooks and Slack / Teams / Google Chat
CREATE TABLE integration_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  kind text NOT NULL CHECK (kind IN ('webhook','slack','teams','gchat')),
  name text NOT NULL,
  url_enc bytea NOT NULL,                            -- the URL is a credential for chat hooks: AES-256-GCM
  url_host text NOT NULL,                            -- host only, shown in the UI
  secret_enc bytea,                                  -- webhook signing secret (encrypted); null for chat hooks
  events text[] NOT NULL,
  active boolean NOT NULL DEFAULT true,
  cursor_at timestamptz NOT NULL DEFAULT now(),      -- events newer than this have not been scanned yet
  last_status text,
  last_at timestamptz,
  failures int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE TABLE integration_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  endpoint_id uuid NOT NULL,
  event text NOT NULL,
  dedupe_key text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','blocked')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  http_status int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (endpoint_id, dedupe_key),
  FOREIGN KEY (org_id, endpoint_id) REFERENCES integration_endpoints (org_id, id) ON DELETE CASCADE
);
CREATE INDEX integration_deliveries_due_idx ON integration_deliveries (status, next_attempt_at);

-- Scheduled export of a dataset to Google Sheets (needs the Google OAuth app; until then the run is recorded as no_provider).
CREATE TABLE sheet_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  dataset text NOT NULL CHECK (dataset IN ('findings','ranks','actions','ai_metrics')),
  spreadsheet_id text NOT NULL,
  sheet_name text NOT NULL DEFAULT 'DDSEO',
  cadence text NOT NULL DEFAULT 'weekly' CHECK (cadence IN ('daily','weekly')),
  last_run_at timestamptz,
  last_status text,
  last_rows int,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);

-- ---------------------------------------------------------------- Public API keys (only a SHA-256 hash is stored)
CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  name text NOT NULL,
  prefix text NOT NULL,                              -- first characters, to recognise a key in the list
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE TABLE api_key_index (
  key_hash text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id),
  key_id uuid NOT NULL
);
GRANT SELECT, INSERT, DELETE ON api_key_index TO ddseo_app;

-- ---------------------------------------------------------------- PWA push subscriptions (per user, like alert_prefs)
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  locale text NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO ddseo_app;
ALTER TABLE alert_prefs ADD COLUMN push_on boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------- Competitor watch: sitemap URL baseline and new pages
CREATE TABLE competitor_watch (
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  last_run_at timestamptz,
  last_status text,
  PRIMARY KEY (project_id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE TABLE competitor_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  domain text NOT NULL,
  url text NOT NULL,
  baseline boolean NOT NULL DEFAULT false,           -- seen on the first run: not "new"
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, url),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX competitor_pages_new_idx ON competitor_pages (project_id, first_seen_at DESC) WHERE NOT baseline;

-- ---------------------------------------------------------------- Search update timeline (global, owner-editable in the admin panel)
CREATE TABLE search_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_on date NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('core','spam','helpful_content','reviews','other')),
  url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (starts_on, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON search_updates TO ddseo_app;
INSERT INTO search_updates (starts_on, name, kind) VALUES
  ('2023-03-15', 'March 2023 core update', 'core'),
  ('2023-08-22', 'August 2023 core update', 'core'),
  ('2023-10-05', 'October 2023 spam update', 'spam'),
  ('2023-10-05', 'October 2023 core update', 'core'),
  ('2023-11-02', 'November 2023 core update', 'core'),
  ('2024-03-05', 'March 2024 core update', 'core'),
  ('2024-03-05', 'March 2024 spam update', 'spam'),
  ('2024-08-15', 'August 2024 core update', 'core'),
  ('2024-11-11', 'November 2024 core update', 'core'),
  ('2024-12-12', 'December 2024 core update', 'core'),
  ('2024-12-19', 'December 2024 spam update', 'spam'),
  ('2025-03-13', 'March 2025 core update', 'core'),
  ('2025-06-30', 'June 2025 core update', 'core'),
  ('2025-08-26', 'August 2025 spam update', 'spam');

-- ---------------------------------------------------------------- Referral: +30 days on the licence when an invited company redeems a key
CREATE TABLE referral_codes (
  org_id uuid PRIMARY KEY REFERENCES organisations(id),
  code text NOT NULL UNIQUE,
  credit_days int NOT NULL DEFAULT 0,                -- earned while the referrer had no active licence; added when they redeem one
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE referral_code_index (
  code text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id)
);
GRANT SELECT, INSERT ON referral_code_index TO ddseo_app;
CREATE TABLE referral_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id), -- the referrer
  referred_org_id uuid NOT NULL UNIQUE REFERENCES organisations(id),
  claimed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded','skipped')),
  reward_days int,
  note text,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  rewarded_at timestamptz,
  UNIQUE (org_id, id)
);
CREATE TABLE referral_claim_index (
  referred_org_id uuid PRIMARY KEY REFERENCES organisations(id),
  referrer_org_id uuid NOT NULL REFERENCES organisations(id),
  claim_id uuid NOT NULL
);
GRANT SELECT, INSERT, DELETE ON referral_claim_index TO ddseo_app;

-- ---------------------------------------------------------------- RLS for the tenant tables above
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['site_monitors','monitor_events','uptime_checks','integration_endpoints','integration_deliveries','sheet_exports','api_keys','competitor_watch','competitor_pages','referral_codes','referral_claims']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ddseo_app', t);
  END LOOP;
END $$;
