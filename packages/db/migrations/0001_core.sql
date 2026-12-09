-- DDSEO core records (blueprint §7). Additive migrations only.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE obs_status AS ENUM ('ok','no_data','filtered','refused','unavailable','failed','stale');
CREATE TYPE info_class AS ENUM ('connected','observed','estimated','generated');
CREATE TYPE member_role AS ENUM ('owner','admin','analyst','client_viewer');

-- Tenancy
CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  name text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role member_role NOT NULL,
  client_id uuid REFERENCES clients(id), -- set for client_viewer
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

-- Projects
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  client_id uuid REFERENCES clients(id),
  name text NOT NULL,
  root_url text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Dubai',
  currency char(3) NOT NULL DEFAULT 'AED',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('website','gsc','ga4')),
  external_id text NOT NULL,
  UNIQUE (project_id, kind, external_id)
);
CREATE TABLE markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  country char(2) NOT NULL,
  lang text NOT NULL,
  device text NOT NULL CHECK (device IN ('desktop','mobile')),
  UNIQUE (project_id, country, lang, device)
);
CREATE TABLE goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  description text NOT NULL,
  priority_pages text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE competitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  domain text NOT NULL
);

-- Connectors and provider registry
CREATE TABLE connectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid REFERENCES projects(id),
  provider text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  token_ciphertext bytea,           -- AES-256-GCM, key in TOKEN_ENC_KEY
  status text NOT NULL DEFAULT 'pending',
  last_ok_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Global registry (not tenant data): what each provider's data may be used for
CREATE TABLE provider_contracts (
  provider text NOT NULL,
  endpoint text NOT NULL,
  markets text[] NOT NULL DEFAULT '{}',
  price_unit text NOT NULL,
  unit_price_usd numeric(12,6) NOT NULL,
  retention_days int NOT NULL,
  attribution text NOT NULL,
  allowed_outputs text[] NOT NULL, -- display|report|export|api
  PRIMARY KEY (provider, endpoint)
);

-- Keywords and AI cohorts
CREATE TABLE keyword_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  name text NOT NULL
);
CREATE TABLE keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  keyword_set_id uuid NOT NULL REFERENCES keyword_sets(id),
  text text NOT NULL,
  lang text NOT NULL,
  intent text
);
CREATE TABLE prompt_cohorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  name text NOT NULL,
  version int NOT NULL DEFAULT 1,
  lang text NOT NULL,
  region text NOT NULL,
  collection_policy jsonb NOT NULL,
  UNIQUE (project_id, name, version)
);
CREATE TABLE prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  cohort_id uuid NOT NULL REFERENCES prompt_cohorts(id),
  text text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('customer','search_query','generated'))
);
CREATE TABLE brand_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  cohort_id uuid NOT NULL REFERENCES prompt_cohorts(id),
  alias text NOT NULL,
  script text NOT NULL CHECK (script IN ('latin','arabic','transliterated'))
);

-- Crawling and evidence
CREATE TABLE evidence_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  storage_key text NOT NULL,
  sha256 char(64) NOT NULL,
  content_type text NOT NULL,
  bytes int NOT NULL,
  captured_at timestamptz NOT NULL,
  expires_at timestamptz,
  retention_status text NOT NULL DEFAULT 'retained' CHECK (retention_status IN ('retained','expired'))
);
CREATE TABLE crawl_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  mode text NOT NULL DEFAULT 'http' CHECK (mode IN ('http','render')),
  rule_version text NOT NULL,
  max_pages int NOT NULL,
  max_depth int NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  checkpoint jsonb,
  pages_crawled int NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE crawl_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  crawl_run_id uuid NOT NULL REFERENCES crawl_runs(id),
  url text NOT NULL,
  depth int NOT NULL,
  status_code int,
  fetch_status obs_status NOT NULL,
  redirect_chain text[] NOT NULL DEFAULT '{}',
  content_type text,
  title text,
  meta_robots text,
  canonical text,
  h1 text[] NOT NULL DEFAULT '{}',
  hreflang jsonb NOT NULL DEFAULT '[]',
  schema_blocks jsonb NOT NULL DEFAULT '[]',
  outlinks text[] NOT NULL DEFAULT '{}',
  template_key text,
  fetched_at timestamptz NOT NULL,
  evidence_id uuid REFERENCES evidence_objects(id),
  UNIQUE (crawl_run_id, url)
);

-- Observations and metrics
CREATE TABLE observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  info_class info_class NOT NULL,
  source text NOT NULL,
  method text NOT NULL,
  methodology text,
  observed_at timestamptz NOT NULL,
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  geo text, lang text, device_or_surface text, source_version text,
  status obs_status NOT NULL,
  value jsonb,
  evidence_id uuid REFERENCES evidence_objects(id),
  is_demo boolean NOT NULL DEFAULT false,
  CHECK (status = 'ok' OR value IS NULL),
  CHECK (info_class <> 'estimated' OR methodology IS NOT NULL)
);
CREATE INDEX observations_subject_idx ON observations (project_id, subject_type, subject_id, observed_at DESC);
CREATE TABLE derived_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  metric_key text NOT NULL,
  calc_version int NOT NULL,
  numerator numeric, denominator numeric, value numeric,
  window_start timestamptz NOT NULL, window_end timestamptz NOT NULL,
  input_refs uuid[] NOT NULL DEFAULT '{}',
  computed_at timestamptz NOT NULL DEFAULT now()
);

-- Findings, actions, delivery
CREATE TABLE findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  rule_id text NOT NULL,
  rule_version int NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical','high','medium','low')),
  template_key text,
  detection_confidence numeric(3,2) NOT NULL,
  affected_count int NOT NULL,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','in_action','resolved','dismissed')),
  first_seen_run uuid NOT NULL REFERENCES crawl_runs(id),
  last_seen_run uuid NOT NULL REFERENCES crawl_runs(id),
  evidence jsonb NOT NULL,
  UNIQUE (project_id, rule_id, template_key)
);
CREATE TABLE finding_urls (
  org_id uuid NOT NULL REFERENCES organisations(id),
  finding_id uuid NOT NULL REFERENCES findings(id),
  url text NOT NULL,
  detail jsonb,
  PRIMARY KEY (finding_id, url)
);
CREATE TABLE actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  finding_id uuid REFERENCES findings(id),
  title text NOT NULL,
  owner_user_id uuid REFERENCES users(id),
  due_date date,
  effort text,
  priority_components jsonb NOT NULL,
  priority_score int NOT NULL,
  priority_override int,
  technical_status text NOT NULL DEFAULT 'todo' CHECK (technical_status IN ('todo','in_progress','awaiting_verification','verified','failed_verification')),
  outcome_status text NOT NULL DEFAULT 'not_started' CHECK (outcome_status IN ('not_started','observing','evaluated')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE action_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  action_id uuid NOT NULL REFERENCES actions(id),
  user_id uuid REFERENCES users(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  action_id uuid NOT NULL REFERENCES actions(id),
  approver_user_id uuid NOT NULL REFERENCES users(id),
  decision text NOT NULL CHECK (decision IN ('approved','rejected')),
  source_version text,
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  action_id uuid NOT NULL REFERENCES actions(id),
  channel text NOT NULL,
  diff text NOT NULL,
  base_version text NOT NULL,
  rollback_ref text,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  action_id uuid NOT NULL REFERENCES actions(id),
  crawl_run_id uuid REFERENCES crawl_runs(id),
  passed boolean NOT NULL,
  evidence jsonb NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);

-- Reports
CREATE TABLE report_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  name text NOT NULL,
  definition jsonb NOT NULL
);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  template_id uuid REFERENCES report_templates(id),
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  report_id uuid NOT NULL REFERENCES reports(id),
  observation_ids uuid[] NOT NULL,
  finding_ids uuid[] NOT NULL,
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Usage, jobs, audit
CREATE TABLE budgets (
  org_id uuid NOT NULL REFERENCES organisations(id),
  month date NOT NULL,
  cap_units numeric(14,4) NOT NULL,
  reserved_units numeric(14,4) NOT NULL DEFAULT 0,
  used_units numeric(14,4) NOT NULL DEFAULT 0,
  CHECK (reserved_units + used_units <= cap_units),
  PRIMARY KEY (org_id, month)
);
CREATE TABLE usage_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  job_id uuid,
  units numeric(14,4) NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','settled','released')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE usage_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  reservation_id uuid REFERENCES usage_reservations(id),
  provider text NOT NULL,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL,
  cost_usd numeric(12,6) NOT NULL,
  provider_charge_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_charge_ref)
);
CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  kind text NOT NULL,
  idempotency_key text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, idempotency_key)
);
CREATE TABLE outbox_events (
  id bigserial PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id),
  topic text NOT NULL,
  payload jsonb NOT NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id),
  actor text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
