-- Admin panel (plan §2U). Additive. All tables here are global platform tables (no tenant data), so no org_id/RLS;
-- the tenant tables keep their FORCE RLS untouched. Cross-tenant admin views read the two index tables below or visit one org at a time via withTenant.
CREATE TABLE admins (
  email text PRIMARY KEY CHECK (email = lower(email)),
  added_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid,
  actor_email text NOT NULL,
  action text NOT NULL,
  target text,
  before jsonb,
  after jsonb,
  ip text
);
CREATE INDEX admin_audit_log_at_idx ON admin_audit_log (at DESC);
CREATE TABLE admin_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Provider spend per day, written when a charge is settled (budget.ts). Source for the dashboard chart and monthly provider caps.
CREATE TABLE provider_spend_daily (
  day date NOT NULL,
  provider text NOT NULL,
  cost_usd numeric(14,6) NOT NULL DEFAULT 0,
  calls int NOT NULL DEFAULT 0,
  PRIMARY KEY (day, provider)
);
-- Per-workspace admin overrides: limits (partial JSON over the licence limits) and a hard suspension that works without a licence.
CREATE TABLE workspace_overrides (
  org_id uuid PRIMARY KEY,
  limits jsonb,
  suspended boolean NOT NULL DEFAULT false,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Directory of workspaces and memberships kept by triggers, so the admin panel can list them without weakening RLS (name/role only, no tenant content).
CREATE TABLE admin_org_index (
  org_id uuid PRIMARY KEY,
  name text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL
);
CREATE TABLE admin_member_index (
  org_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY (org_id, user_id)
);
CREATE INDEX admin_member_user_idx ON admin_member_index (user_id);

CREATE FUNCTION admin_index_org() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO admin_org_index (org_id, name, is_demo, created_at) VALUES (NEW.id, NEW.name, NEW.is_demo, NEW.created_at)
  ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name, is_demo = EXCLUDED.is_demo;
  RETURN NEW;
END $$;
CREATE TRIGGER organisations_admin_index AFTER INSERT OR UPDATE OF name, is_demo ON organisations FOR EACH ROW EXECUTE FUNCTION admin_index_org();
CREATE FUNCTION admin_index_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM admin_member_index WHERE org_id = OLD.org_id AND user_id = OLD.user_id;
    RETURN OLD;
  END IF;
  INSERT INTO admin_member_index (org_id, user_id, role) VALUES (NEW.org_id, NEW.user_id, NEW.role::text)
  ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role;
  RETURN NEW;
END $$;
CREATE TRIGGER memberships_admin_index AFTER INSERT OR UPDATE OR DELETE ON memberships FOR EACH ROW EXECUTE FUNCTION admin_index_member();

-- Backfill as the table owner (FORCE is lifted only for these two statements, inside this migration).
ALTER TABLE organisations NO FORCE ROW LEVEL SECURITY;
INSERT INTO admin_org_index (org_id, name, is_demo, created_at) SELECT id, name, is_demo, created_at FROM organisations ON CONFLICT DO NOTHING;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
ALTER TABLE memberships NO FORCE ROW LEVEL SECURITY;
INSERT INTO admin_member_index (org_id, user_id, role) SELECT org_id, user_id, role::text FROM memberships ON CONFLICT DO NOTHING;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE users ADD COLUMN disabled_at timestamptz;
ALTER TABLE licence_requests ADD COLUMN site text, ADD COLUMN note text, ADD COLUMN decided_at timestamptz, ADD COLUMN decided_by text, ADD COLUMN reject_reason text;

GRANT SELECT, INSERT, UPDATE, DELETE ON admins, admin_settings, provider_spend_daily, workspace_overrides, admin_org_index, admin_member_index TO ddseo_app;
GRANT SELECT, INSERT ON admin_audit_log TO ddseo_app;   -- append-only for the runtime role
GRANT USAGE, SELECT ON SEQUENCE admin_audit_log_id_seq TO ddseo_app;
