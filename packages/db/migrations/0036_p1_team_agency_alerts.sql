-- Post-launch P1 (plan 2S). Additive only.
-- Team invitations (roles: admin / analyst / client_viewer; owner is never invited).
CREATE TABLE team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  email text NOT NULL,
  role member_role NOT NULL CHECK (role IN ('admin','analyst','client_viewer')),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX team_invites_pending_idx ON team_invites (org_id, lower(email)) WHERE accepted_at IS NULL;
ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY; ALTER TABLE team_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON team_invites USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON team_invites TO ddseo_app;
-- Lookup for the accept link (no tenant context exists there): token hash -> invite, nothing else.
CREATE TABLE team_invite_index (
  token_hash text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organisations(id),
  invite_id uuid NOT NULL,
  email text NOT NULL,
  role member_role NOT NULL,
  expires_at timestamptz NOT NULL
);
GRANT SELECT, INSERT, DELETE ON team_invite_index TO ddseo_app;

-- Agency: client workspaces under one licence holder. A client workspace is its own organisation (full isolation) that shares the agency licence.
CREATE TABLE agency_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),          -- the agency workspace
  client_org_id uuid NOT NULL UNIQUE REFERENCES organisations(id),
  name text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
ALTER TABLE agency_clients ENABLE ROW LEVEL SECURITY; ALTER TABLE agency_clients FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON agency_clients USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, DELETE ON agency_clients TO ddseo_app;
-- Which agency a client workspace belongs to (plan and licence inheritance run without a tenant context).
CREATE TABLE agency_link_index (
  client_org_id uuid PRIMARY KEY REFERENCES organisations(id),
  agency_org_id uuid NOT NULL REFERENCES organisations(id)
);
GRANT SELECT, INSERT, DELETE ON agency_link_index TO ddseo_app;
-- White-label branding used on client reports and share links (set on the agency workspace; clients inherit it).
CREATE TABLE agency_brand (
  org_id uuid PRIMARY KEY REFERENCES organisations(id),
  display_name text NOT NULL,
  logo_data text,                       -- small png/jpeg/webp data URI
  primary_colour text NOT NULL DEFAULT '#0f766e' CHECK (primary_colour ~ '^#[0-9a-fA-F]{6}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE agency_brand ENABLE ROW LEVEL SECURITY; ALTER TABLE agency_brand FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON agency_brand USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON agency_brand TO ddseo_app;

-- Per-user alert settings (account level, like user_prefs; the API only touches the signed-in user's row).
CREATE TABLE alert_prefs (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  instant_critical boolean NOT NULL DEFAULT true,
  instant_drops boolean NOT NULL DEFAULT true,
  whatsapp_number text,
  whatsapp_on boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON alert_prefs TO ddseo_app;

-- Merge planner: proposals only. Approving records the decision; DDSEO never redirects by itself.
CREATE TABLE merge_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  topic text NOT NULL,
  keeper_url text NOT NULL,
  members jsonb NOT NULL,
  outline jsonb NOT NULL,
  redirects jsonb NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','dismissed')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, keeper_url),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE merge_plans ENABLE ROW LEVEL SECURITY; ALTER TABLE merge_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON merge_plans USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON merge_plans TO ddseo_app;

-- Brand voice: rules and example text per project; AI drafts and title options are checked against it (flags only).
CREATE TABLE brand_voice (
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  voice jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE brand_voice ENABLE ROW LEVEL SECURITY; ALTER TABLE brand_voice FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON brand_voice USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON brand_voice TO ddseo_app;
