-- Row-level security (blueprint §8). Runtime role ddseo_app is NOT the owner, and RLS is FORCEd.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients','memberships','projects','properties','markets','goals','competitors','connectors',
    'keyword_sets','keywords','prompt_cohorts','prompts','brand_aliases','evidence_objects',
    'crawl_runs','crawl_pages','observations','derived_metrics','findings','finding_urls',
    'actions','action_comments','approvals','deployments','validations','report_templates',
    'reports','report_snapshots','budgets','usage_reservations','usage_ledger','jobs',
    'outbox_events','audit_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
      WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;

ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organisations
  USING (id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.org_id', true), '')::uuid);

GRANT USAGE ON SCHEMA public TO ddseo_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ddseo_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ddseo_app;
REVOKE INSERT, UPDATE, DELETE ON provider_contracts FROM ddseo_app;
-- observations are append-only for the app
REVOKE UPDATE, DELETE ON observations FROM ddseo_app;
