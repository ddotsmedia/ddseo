// Complete suite chunk C4b: agency cross-client issues. Pure grouping, no I/O.
export interface CrossFindingRow { client_org_id: string; client_name: string; finding_id: string; project_id: string; rule_id: string; template_key: string | null; severity: string; affected_count: number; state: string; title: string | null }
export interface CrossIssueClient { orgId: string; name: string; findingId: string; projectId: string; severity: string; affected: number; state: string }
export interface CrossIssue { key: string; ruleId: string; templateKey: string | null; title: string; severity: string; clients: CrossIssueClient[]; clientCount: number; totalAffected: number }
const SEV = ["critical", "high", "medium", "low"];
/** Same rule (and template) on N client workspaces becomes one issue. Worst severity wins; largest groups first. */
export function groupCrossIssues(rows: CrossFindingRow[]): CrossIssue[] {
  const m = new Map<string, CrossIssue>();
  for (const r of rows) {
    const key = `${r.rule_id}|${r.template_key ?? ""}`;
    let g = m.get(key);
    if (!g) { g = { key, ruleId: r.rule_id, templateKey: r.template_key, title: r.title ?? r.rule_id, severity: r.severity, clients: [], clientCount: 0, totalAffected: 0 }; m.set(key, g); }
    if (SEV.indexOf(r.severity) < SEV.indexOf(g.severity)) g.severity = r.severity;
    g.clients.push({ orgId: r.client_org_id, name: r.client_name, findingId: r.finding_id, projectId: r.project_id, severity: r.severity, affected: r.affected_count, state: r.state });
    g.totalAffected += r.affected_count;
  }
  for (const g of m.values()) g.clientCount = new Set(g.clients.map((c) => c.orgId)).size;
  return [...m.values()].sort((a, b) => b.clientCount - a.clientCount || SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || b.totalAffected - a.totalAffected);
}
/** Shared fix guide: the rule's plain fix text when known, else a pointer to the per-client evidence. */
export function sharedFixGuide(ruleId: string, texts: Record<string, { fixEn: string; fixAr: string }>, lang: "en" | "ar"): string {
  const t = texts[ruleId];
  if (t) return lang === "ar" ? t.fixAr : t.fixEn;
  return lang === "ar" ? "افتح الاكتشاف في كل مساحة عمل لرؤية الأدلة وخطوات الإصلاح." : "Open the finding in each workspace for its evidence and fix steps.";
}
