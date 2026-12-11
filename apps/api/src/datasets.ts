import type { Db } from "@ddseo/db";
import { columnOf, COLUMN_LABEL, type LookerDataset } from "@ddseo/shared";

export interface Dataset { headers: string[]; rows: Record<string, string | number>[] }

/**
 * The four datasets behind the public API, Looker Studio CSV and the Google Sheets export. Only DDSEO's own derived values: a rank is the position of the own site (never the
 * provider's SERP rows), AI metrics are counts and rates. Missing values are blank, never 0.
 */
export async function loadDataset(db: Db, projectId: string, dataset: LookerDataset, now = new Date()): Promise<Dataset> {
  if (dataset === "findings") {
    const headers = ["id", "rule_id", "severity", "state", "affected_urls", "first_seen"];
    const rows = (await db.query<{ id: string; rule_id: string; severity: string; state: string; affected_count: number; created_at: Date }>(
      "SELECT f.id, f.rule_id, f.severity, f.state, f.affected_count, r.created_at FROM findings f JOIN crawl_runs r ON r.id = f.first_seen_run WHERE f.project_id = $1 ORDER BY array_position(ARRAY['critical','high','medium','low'], f.severity), f.affected_count DESC, f.rule_id", [projectId])).rows;
    return { headers, rows: rows.map((r) => ({ id: r.id, rule_id: r.rule_id, severity: r.severity, state: r.state, affected_urls: r.affected_count, first_seen: r.created_at.toISOString().slice(0, 10) })) };
  }
  if (dataset === "ranks") {
    const headers = ["keyword", "position", "previous_position", "url", "checked_at"];
    const rk = (await db.query<{ subject_id: string; rank: number | null; url: string | null; observed_at: Date; rn: number }>(
      `SELECT subject_id, (value->>'rank')::int AS rank, value->>'url' AS url, observed_at, rn FROM (SELECT subject_id, value, observed_at, (row_number() OVER (PARTITION BY subject_id ORDER BY observed_at DESC))::int rn
         FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok') x WHERE rn <= 2`, [projectId])).rows;
    const by = new Map<string, { cur?: (typeof rk)[number]; prev?: (typeof rk)[number] }>();
    for (const r of rk) { const e = by.get(r.subject_id) ?? {}; if (r.rn === 1) e.cur = r; else e.prev = r; by.set(r.subject_id, e); }
    return { headers, rows: [...by.entries()].filter(([, e]) => e.cur).sort((a, b) => a[0].localeCompare(b[0])).map(([k, e]) => ({ keyword: k, position: e.cur!.rank ?? "", previous_position: e.prev?.rank ?? "", url: e.cur!.url ?? "", checked_at: e.cur!.observed_at.toISOString().slice(0, 10) })) };
  }
  if (dataset === "actions") {
    const headers = ["id", "title", "column", "status", "due_date", "assignee", "severity", "priority"];
    const rows = (await db.query<{ id: string; title: string; technical_status: string; due_date: Date | null; email: string | null; severity: string | null; priority_score: number }>(
      "SELECT a.id, a.title, a.technical_status, a.due_date, u.email, f.severity, a.priority_score FROM actions a LEFT JOIN findings f ON f.id = a.finding_id LEFT JOIN users u ON u.id = a.owner_user_id WHERE a.project_id = $1 ORDER BY a.priority_score DESC, a.created_at", [projectId])).rows;
    return { headers, rows: rows.map((r) => ({ id: r.id, title: r.title, column: COLUMN_LABEL[columnOf(r.technical_status)].en, status: r.technical_status, due_date: r.due_date ? r.due_date.toISOString().slice(0, 10) : "", assignee: r.email ?? "", severity: r.severity ?? "", priority: r.priority_score })) };
  }
  const headers = ["surface", "answers", "mentions", "mention_rate", "citations", "period_days"];
  const dom = (await db.query<{ domain: string }>("SELECT domain FROM projects WHERE id = $1", [projectId])).rows[0]?.domain ?? "";
  const rows = (await db.query<{ surface: string; n: number; m: number; c: number }>(
    `SELECT surface, count(*)::int n, count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int m,
            count(*) FILTER (WHERE coalesce(corrected, extraction)->'citedDomains' ? $2)::int c
       FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND NOT is_demo AND observed_at > $3::timestamptz - interval '28 days' GROUP BY surface ORDER BY surface`, [projectId, dom, now])).rows;
  return { headers, rows: rows.map((r) => ({ surface: r.surface, answers: r.n, mentions: r.m, mention_rate: r.n ? Math.round((r.m / r.n) * 1000) / 10 : "", citations: r.c, period_days: 28 })) };
}
