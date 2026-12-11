import { withTenant } from "@ddseo/db";
import { competitorDigestText, digestExtraLines, doNext, weeklyDigestText, type Lang } from "@ddseo/shared";
import { competitorWatch } from "./competitor.js";
import { projectChanges } from "./alerts.js";
import type pg from "pg";
import { sendMail, type SendFn } from "./mail.js";

/** ISO-ish week key (UTC): one digest per user, project and week. */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7)).padStart(2, "0")}`;
}

/** Weekly "Your SEO this week": top 3 wins and top 3 to-dos in plain language, plus (when measured) new critical issues, ranking drops and the AI mention change. Monday (UTC) from 06:00; dedupe key makes any extra run a no-op. Users can opt out in Settings. Returns emails sent or queued. */
export async function sendWeeklyDigests(pool: pg.Pool, o: { now?: Date; send?: SendFn; baseUrl?: string; force?: boolean } = {}): Promise<number> {
  const now = o.now ?? new Date();
  if (!o.force && !(now.getUTCDay() === 1 && now.getUTCHours() >= 6)) return 0;
  const base = (o.baseUrl ?? process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com").replace(/\/$/, "");
  const rows = (await pool.query<{ org_id: string; user_id: string; email: string; locale: Lang }>(
    `SELECT m.org_id, m.user_id, u.email, coalesce(p.locale, 'en') AS locale
       FROM admin_member_index m JOIN users u ON u.id = m.user_id JOIN admin_org_index oi ON oi.org_id = m.org_id
       LEFT JOIN user_prefs p ON p.user_id = u.id
      WHERE m.role IN ('owner','admin','analyst') AND NOT oi.is_demo AND u.disabled_at IS NULL AND coalesce(p.weekly_email, true)
        AND NOT EXISTS (SELECT 1 FROM internal_accounts ia WHERE ia.email = lower(u.email))
        AND NOT EXISTS (SELECT 1 FROM licences l WHERE l.redeemed_org = coalesce((SELECT agency_org_id FROM agency_link_index WHERE client_org_id = m.org_id), m.org_id) AND l.status = 'redeemed' AND (l.suspended OR l.expires_at < $1))`, [now])).rows;
  const byOrg = new Map<string, typeof rows>();
  for (const r of rows) byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), r]);
  const wk = weekKey(now);
  let sent = 0;
  for (const [orgId, members] of byOrg) {
    const projects = await withTenant(orgId, async (db) => {
      const ps = (await db.query<{ id: string; name: string }>("SELECT id, name FROM projects WHERE archived_at IS NULL AND NOT is_demo AND EXISTS (SELECT 1 FROM crawl_runs c WHERE c.project_id = projects.id AND c.status = 'completed') ORDER BY created_at LIMIT 5")).rows;
      const out = [];
      for (const p of ps) {
        const wins = (await db.query<{ title: string | null; rule_id: string; n: number }>("SELECT evidence->>'title' AS title, rule_id, affected_count AS n FROM findings WHERE project_id = $1 AND state = 'resolved' AND resolved_at > $2::timestamptz - interval '7 days' ORDER BY array_position(ARRAY['critical','high','medium','low'], severity), affected_count DESC LIMIT 3", [p.id, now])).rows;
        const open = (await db.query<{ id: string; rule_id: string; severity: string; affected_count: number; title: string | null }>("SELECT id, rule_id, severity, affected_count, evidence->>'title' AS title FROM findings WHERE project_id = $1 AND state IN ('open','in_action')", [p.id])).rows;
        out.push({ ...p, wins, open, extra: await projectChanges(db, p.id, now, 7), orgId });
      }
      return out;
    }, pool);
    // plan 2T competitor watch: new competitor pages, rank jumps and new AI citations, measured data only (empty = no section)
    const cwByProject = new Map<string, Awaited<ReturnType<typeof competitorWatch>>>();
    for (const p of projects) cwByProject.set(p.id, await competitorWatch(pool, orgId, p.id, now, 7).catch(() => ({ competitors: [], lastRunAt: null, lastStatus: null, newPages: [], rankJumps: [], citations: [] })));
    for (const m of members) for (const p0 of projects) {
      const p = { ...p0, cw: competitorDigestText(cwByProject.get(p0.id)!, m.locale) };
      const todos = doNext(p.open.map((f) => ({ id: f.id, ruleId: f.rule_id, severity: f.severity, affected: f.affected_count, title: f.title })), m.locale, 3).map((x) => ({ title: x.title, effortLabel: x.effortLabel }));
      const { subject, body } = weeklyDigestText({ project: p.name, wins: p.wins.map((w) => ({ title: w.title ?? w.rule_id, pages: w.n || undefined })), todos, link: `${base}${m.locale === "ar" ? "/ar" : ""}/dashboard`, lang: m.locale, extra: [...digestExtraLines(p.extra, m.locale), ...(p.cw.length ? ["", m.locale === "ar" ? "مراقبة المنافسين" : "Competitor watch", ...p.cw] : [])] });
      if ((await sendMail(pool, { to: m.email, kind: "weekly_digest", subject, body, dedupeKey: `digest:${m.user_id}:${p.id}:${wk}` }, o.send)) !== "duplicate") sent++;
    }
  }
  return sent;
}
