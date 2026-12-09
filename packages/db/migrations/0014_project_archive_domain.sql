-- Additive: projects get a normalised domain (host without www, generated from root_url) and an archive flag.
-- Duplicates already present are archived (oldest per org+domain kept) so the unique index can exist.
-- FORCE RLS is lifted only inside this migration transaction so the owner can see every tenant's rows for the one-off dedupe.
ALTER TABLE projects
  ADD COLUMN domain text GENERATED ALWAYS AS (lower(regexp_replace(substring(root_url from '^[a-zA-Z][a-zA-Z0-9+.-]*://([^/:?#]+)'), '^www\.', ''))) STORED,
  ADD COLUMN archived_at timestamptz;
ALTER TABLE projects NO FORCE ROW LEVEL SECURITY;
UPDATE projects p SET archived_at = now()
 WHERE EXISTS (SELECT 1 FROM projects q WHERE q.org_id = p.org_id AND q.domain = p.domain AND (q.created_at, q.id) < (p.created_at, p.id));
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX projects_org_domain_active_uk ON projects (org_id, domain) WHERE archived_at IS NULL;
