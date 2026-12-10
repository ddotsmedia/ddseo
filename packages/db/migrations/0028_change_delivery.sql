-- Additive: controlled change delivery (S8). DDSEO never writes to a customer site: customer-side agents PULL approved changes with a token, check hashes, apply, and acknowledge.
CREATE TABLE change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('title_meta','brand_facts','template_schema','internal_link')),
  field text NOT NULL CHECK (field IN ('title','meta_description','jsonld','internal_link')),
  target_url text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('wordpress_plugin','cloudflare_worker','api')),
  proposed jsonb NOT NULL,                         -- { value: string } (JSON-encoded text for jsonld / link)
  base_value text,                                 -- value seen when the change was prepared (null = absent)
  base_hash text NOT NULL,
  base_run_id uuid,
  applied_hash text,
  diff text NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','approved','scheduled','paused','delivered','applied','verified','failed_verification','conflict','rejected','rollback_requested','rolled_back','rollback_conflict')),
  version int NOT NULL DEFAULT 1,
  scheduled_for timestamptz,
  created_by uuid REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  applied_at timestamptz,
  verified_at timestamptz,
  evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
CREATE INDEX change_requests_project_idx ON change_requests (project_id, status);
CREATE TABLE delivery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  channel text NOT NULL CHECK (channel IN ('wordpress_plugin','cloudflare_worker','api')),
  token_hash text NOT NULL UNIQUE,
  hint text NOT NULL,
  created_by uuid REFERENCES users(id),
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE change_requests ENABLE ROW LEVEL SECURITY; ALTER TABLE change_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE delivery_tokens ENABLE ROW LEVEL SECURITY; ALTER TABLE delivery_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON change_requests USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON delivery_tokens USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON change_requests, delivery_tokens TO ddseo_app;
