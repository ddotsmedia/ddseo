-- Complete suite chunk C4b (plan 2Z agency cross-client issues). Additive.
-- Same directory-table pattern as 0030: a global, trigger-maintained summary of findings (rule, severity, counts, title only; no URLs, no evidence)
-- that is NOT granted to the runtime role. The only read path is the SECURITY DEFINER function below: read-only, keyed to the caller's
-- owner/admin membership of the agency workspace, and the client list is derived from agency_link_index. Tenant tables keep FORCE RLS untouched.
CREATE TABLE agency_finding_index (
  finding_id uuid PRIMARY KEY,
  org_id uuid NOT NULL,
  project_id uuid NOT NULL,
  rule_id text NOT NULL,
  template_key text,
  severity text NOT NULL,
  affected_count int NOT NULL,
  state text NOT NULL,
  title text
);
CREATE INDEX agency_finding_index_org_idx ON agency_finding_index (org_id);
CREATE INDEX agency_finding_index_rule_idx ON agency_finding_index (rule_id);

CREATE FUNCTION agency_index_finding() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM agency_finding_index WHERE finding_id = OLD.id;
    RETURN OLD;
  END IF;
  INSERT INTO agency_finding_index (finding_id, org_id, project_id, rule_id, template_key, severity, affected_count, state, title)
  VALUES (NEW.id, NEW.org_id, NEW.project_id, NEW.rule_id, NEW.template_key, NEW.severity, NEW.affected_count, NEW.state, NEW.evidence->>'title')
  ON CONFLICT (finding_id) DO UPDATE SET severity = EXCLUDED.severity, affected_count = EXCLUDED.affected_count, state = EXCLUDED.state, title = EXCLUDED.title, template_key = EXCLUDED.template_key;
  RETURN NEW;
END $$;
CREATE TRIGGER findings_agency_index AFTER INSERT OR UPDATE OR DELETE ON findings FOR EACH ROW EXECUTE FUNCTION agency_index_finding();

ALTER TABLE findings NO FORCE ROW LEVEL SECURITY;
INSERT INTO agency_finding_index (finding_id, org_id, project_id, rule_id, template_key, severity, affected_count, state, title)
  SELECT id, org_id, project_id, rule_id, template_key, severity, affected_count, state, evidence->>'title' FROM findings ON CONFLICT DO NOTHING;
ALTER TABLE findings FORCE ROW LEVEL SECURITY;

-- Open findings across the client workspaces of one agency. Returns nothing unless p_user is owner/admin of p_agency (admin_member_index, no RLS)
-- and p_agency is not itself a client. Client names come from agency_clients via the link index.
CREATE FUNCTION agency_cross_findings(p_user uuid, p_agency uuid)
RETURNS TABLE (client_org_id uuid, client_name text, finding_id uuid, project_id uuid, rule_id text, template_key text, severity text, affected_count int, state text, title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.client_org_id, coalesce(o.name, 'Client'), f.finding_id, f.project_id, f.rule_id, f.template_key, f.severity, f.affected_count, f.state, f.title
    FROM agency_link_index l
    JOIN admin_member_index m ON m.org_id = l.agency_org_id AND m.user_id = p_user AND m.role IN ('owner','admin')
    JOIN agency_finding_index f ON f.org_id = l.client_org_id
    LEFT JOIN admin_org_index o ON o.org_id = l.client_org_id
   WHERE l.agency_org_id = p_agency AND f.state IN ('open','in_action')
     AND NOT EXISTS (SELECT 1 FROM agency_link_index x WHERE x.client_org_id = p_agency)
$$;
REVOKE ALL ON FUNCTION agency_cross_findings(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agency_cross_findings(uuid, uuid) TO ddseo_app;
-- agency_finding_index itself is deliberately not granted to ddseo_app.
