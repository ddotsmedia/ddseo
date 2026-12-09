-- Additive: KPI targets per project. The baseline is captured when the target is set; progress is computed from stored observations.
CREATE TABLE kpi_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id),
  project_id uuid NOT NULL REFERENCES projects(id),
  metric text NOT NULL CHECK (metric IN ('gsc_clicks_28d','gsc_impressions_28d','open_critical_high_findings','keywords_top10','ai_mention_rate')),
  direction text NOT NULL CHECK (direction IN ('increase','decrease')),
  target numeric(18,4) NOT NULL,
  baseline numeric(18,4),                       -- null = the metric had no data when the target was set (never 0)
  baseline_at timestamptz NOT NULL DEFAULT now(),
  due_date date,
  created_by uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, project_id) REFERENCES projects (org_id, id)
);
ALTER TABLE kpi_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE kpi_targets FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON kpi_targets
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON kpi_targets TO ddseo_app;
