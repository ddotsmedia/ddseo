-- Complete suite chunk C4a (plan 2Z S7-S9): one approval queue for redirect exports and canonical proposals.
-- Proposals only. Approving records the decision; DDSEO never changes a customer site.
CREATE TABLE fix_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('redirect_cleanup','canonical')),
  group_key text NOT NULL,
  title text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','dismissed')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (project_id, kind, group_key),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE fix_queue ENABLE ROW LEVEL SECURITY; ALTER TABLE fix_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fix_queue USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON fix_queue TO ddseo_app;
