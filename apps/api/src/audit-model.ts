import type { Db } from "@ddseo/db";
import { auditFromFindings, cwvFixes, type AuditSeverity, type PsiPage } from "@ddseo/shared";

/** Six-step audit of one project (inside a tenant transaction). Shared by the client-audit page, the share link and the white-label print page. */
export async function projectAudit(db: Db, projectId: string, L: "en" | "ar") {
  const runId = (await db.query<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1", [projectId])).rows[0]?.id;
  const f = (await db.query<{ rule_id: string; severity: AuditSeverity; affected_count: number }>("SELECT rule_id, severity, affected_count FROM findings WHERE project_id = $1 AND state IN ('open','in_action')", [projectId])).rows;
  const cwv = (await db.query<{ value: PsiPage }>("SELECT DISTINCT ON (subject_id) value FROM observations WHERE project_id = $1 AND subject_type = 'psi_page' AND status = 'ok' ORDER BY subject_id, observed_at DESC LIMIT 500", [projectId])).rows.map((r) => cwvFixes(r.value, L));
  const poor = cwv.filter((r) => r.lcp.rating === "poor" || r.cls.rating === "poor" || r.inp.rating === "poor");
  const audit = auditFromFindings(f, { crawl: !!runId, speed: cwv.length ? { poor: poor.length, fix: cwv.flatMap((r) => r.fixes)[0]?.text ?? "" } : null }, L);
  return { ...audit, lang: L, sources: { crawl: !!runId, speed: cwv.length > 0 } };
}
