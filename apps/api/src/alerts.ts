import { withTenant, type Db } from "@ddseo/db";
import { BIG_AI_DROP_POINTS, aiMentionChange, instantAlertText, rankDrops, type DigestExtras, type Lang, type RankPoint } from "@ddseo/shared";
import type pg from "pg";
import { sendMail, sendWhatsapp, type SendFn, type WhatsappFn } from "./mail.js";
import { pushToUsers, type PushFn } from "./events.js";

/** What changed for one project in the last `days` days: new critical findings, big rank drops, AI mention change. Only measured data; a missing check is never a change. */
export async function projectChanges(db: Db, projectId: string, now: Date, days: number, aiDays = 7): Promise<DigestExtras & { critical: { id: string; title: string; pages: number }[]; latestRankAt: string | null }> {
  const critical = (await db.query<{ id: string; title: string | null; rule_id: string; n: number }>(
    `SELECT f.id, f.evidence->>'title' AS title, f.rule_id, f.affected_count AS n FROM findings f JOIN crawl_runs r ON r.id = f.first_seen_run
      WHERE f.project_id = $1 AND f.severity = 'critical' AND f.state IN ('open','in_action') AND r.created_at > $2::timestamptz - make_interval(days => $3)
        AND r.id <> (SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at LIMIT 1)
      ORDER BY f.affected_count DESC LIMIT 10`, [projectId, now, days])).rows.map((r) => ({ id: r.id, title: r.title ?? r.rule_id, pages: r.n }));
  const rk = (await db.query<{ subject_id: string; rank: number | null; observed_at: Date; rn: number }>(
    `SELECT subject_id, (value->>'rank')::int AS rank, observed_at, rn FROM (SELECT subject_id, value, observed_at, (row_number() OVER (PARTITION BY subject_id ORDER BY observed_at DESC))::int rn
       FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND observed_at <= $2) x WHERE rn <= 2`, [projectId, now])).rows;
  const by = new Map<string, { cur?: (typeof rk)[number]; prev?: (typeof rk)[number] }>();
  for (const r of rk) { const e = by.get(r.subject_id) ?? {}; if (r.rn === 1) e.cur = r; else e.prev = r; by.set(r.subject_id, e); }
  const since = now.getTime() - days * 86_400_000;
  const points: RankPoint[] = [];
  let latestRankAt: Date | null = null;
  for (const [keyword, e] of by) if (e.cur && e.prev && e.cur.observed_at.getTime() >= since) { points.push({ keyword, previous: e.prev.rank, current: e.cur.rank }); if (!latestRankAt || e.cur.observed_at > latestRankAt) latestRankAt = e.cur.observed_at; }
  const win = async (from: Date, to: Date) => (await db.query<{ m: number; n: number }>(
    "SELECT count(*) FILTER (WHERE coalesce(corrected, extraction)->>'mentionsBrand' = 'true')::int m, count(*)::int n FROM ai_answers WHERE project_id = $1 AND status = 'ok' AND observed_at >= $2 AND observed_at < $3", [projectId, from, to])).rows[0]!;
  const d = aiDays * 86_400_000;   // AI answers are sampled weekly: always compare week against week
  const cur = await win(new Date(now.getTime() - d), now), prev = await win(new Date(now.getTime() - 2 * d), new Date(now.getTime() - d));
  const ai = aiMentionChange({ mentioned: prev.m, total: prev.n }, { mentioned: cur.m, total: cur.n });
  return { critical, newCritical: critical.map((c) => ({ title: c.title, pages: c.pages })), drops: rankDrops(points), ai, latestRankAt: latestRankAt?.toISOString() ?? null };
}

/** Keywords whose ranking page changed between the last two ok checks (both ranking) within 3 days (Google, desktop, market country). */
export async function rankUrlChangesNow(db: Db, projectId: string, now: Date): Promise<{ keyword: string; from: string; to: string }[]> {
  return (await db.query<{ keyword: string; from: string; to: string }>(
    `SELECT subject_id AS keyword, url_prev AS "from", url_now AS "to" FROM (
        SELECT subject_id, observed_at, value->>'url' AS url_now, lag(value->>'url') OVER (PARTITION BY subject_id ORDER BY observed_at) AS url_prev, (row_number() OVER (PARTITION BY subject_id ORDER BY observed_at DESC))::int AS rn
          FROM observations WHERE project_id = $1 AND subject_type = 'keyword_rank' AND status = 'ok' AND observed_at <= $2) x
      WHERE rn = 1 AND url_now IS NOT NULL AND url_prev IS NOT NULL AND url_now <> url_prev AND observed_at > $2::timestamptz - interval '3 days' LIMIT 20`, [projectId, now])).rows;
}

/** Instant alerts: new critical findings, big rank drops, fewer AI answers mentioning the brand. Each goes to every eligible member by email and (if set up) WhatsApp; the outbox dedupe keys make repeated sweeps no-ops. Returns messages sent or queued. */
export async function sendInstantAlerts(pool: pg.Pool, o: { now?: Date; send?: SendFn; sendWa?: WhatsappFn; push?: PushFn; baseUrl?: string } = {}): Promise<number> {
  const now = o.now ?? new Date();
  const base = (o.baseUrl ?? process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com").replace(/\/$/, "");
  const rows = (await pool.query<{ org_id: string; user_id: string; email: string; locale: Lang; ic: boolean; idr: boolean; wa: string | null; wa_on: boolean }>(
    `SELECT m.org_id, m.user_id, u.email, coalesce(p.locale, 'en') AS locale, coalesce(a.instant_critical, true) AS ic, coalesce(a.instant_drops, true) AS idr, a.whatsapp_number AS wa, coalesce(a.whatsapp_on, false) AS wa_on
       FROM admin_member_index m JOIN users u ON u.id = m.user_id JOIN admin_org_index oi ON oi.org_id = m.org_id
       LEFT JOIN user_prefs p ON p.user_id = u.id LEFT JOIN alert_prefs a ON a.user_id = u.id
      WHERE m.role IN ('owner','admin','analyst') AND NOT oi.is_demo AND u.disabled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM internal_accounts ia WHERE ia.email = lower(u.email))
        AND NOT EXISTS (SELECT 1 FROM licences l WHERE l.redeemed_org = coalesce((SELECT agency_org_id FROM agency_link_index WHERE client_org_id = m.org_id), m.org_id) AND l.status = 'redeemed' AND (l.suspended OR l.expires_at < $1))`, [now])).rows;
  const byOrg = new Map<string, typeof rows>();
  for (const r of rows) if (r.ic || r.idr) byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), r]);
  let sent = 0;
  for (const [orgId, members] of byOrg) {
    const projects = await withTenant(orgId, async (db) => {
      const ps = (await db.query<{ id: string; name: string }>("SELECT id, name FROM projects WHERE archived_at IS NULL AND NOT is_demo AND EXISTS (SELECT 1 FROM crawl_runs c WHERE c.project_id = projects.id AND c.status = 'completed') ORDER BY created_at LIMIT 5")).rows;
      return Promise.all(ps.map(async (p) => ({ ...p, ch: await projectChanges(db, p.id, now, 3), urlChanges: await rankUrlChangesNow(db, p.id, now) })));
    }, pool);
    for (const m of members) for (const p of projects) {
      const link = `${base}${m.locale === "ar" ? "/ar" : ""}/dashboard`;
      const msgs: { key: string; kind: "critical" | "rank_drop" | "ai_drop" | "url_change"; detail: string }[] = [];
      if (m.ic) for (const c of p.ch.critical) msgs.push({ key: `crit:${m.user_id}:${c.id}`, kind: "critical", detail: m.locale === "ar" ? `${c.title}${c.pages ? ` (${c.pages} صفحة)` : ""}` : `${c.title}${c.pages ? ` (${c.pages} pages)` : ""}` });
      if (m.idr && p.ch.drops.length) msgs.push({ key: `drop:${m.user_id}:${p.id}:${(p.ch.latestRankAt ?? now.toISOString()).slice(0, 10)}`, kind: "rank_drop", detail: p.ch.drops.slice(0, 5).map((d) => `${d.keyword}: ${d.from} -> ${d.to ?? (m.locale === "ar" ? "خارج النتائج" : "out of the checked results")}`).join("; ") });
      if (m.idr && p.urlChanges.length) msgs.push({ key: `urlchg:${m.user_id}:${p.id}:${now.toISOString().slice(0, 10)}`, kind: "url_change", detail: p.urlChanges.slice(0, 5).map((u) => `${u.keyword}: ${u.from} -> ${u.to}`).join("; ") });
      if (m.idr && p.ch.ai && p.ch.ai.deltaPoints <= -BIG_AI_DROP_POINTS) msgs.push({ key: `aidrop:${m.user_id}:${p.id}:${now.toISOString().slice(0, 10)}`, kind: "ai_drop", detail: `${p.ch.ai.prevPct}% -> ${p.ch.ai.curPct}%` });
      for (const x of msgs) {
        const txt = instantAlertText({ kind: x.kind, project: p.name, detail: x.detail, link, lang: m.locale });
        if ((await sendMail(pool, { to: m.email, kind: "instant_alert", subject: txt.subject, body: txt.body, dedupeKey: x.key }, o.send)) !== "duplicate") sent++;
        await pushToUsers(pool, [m.user_id], { title: txt.subject, body: x.detail, url: `${m.locale === "ar" ? "/ar" : ""}/dashboard` }, x.key, o.push).catch(() => 0);   // PWA push (plan 2T): no-op without a subscription; no_provider without VAPID keys
        if (m.wa_on && m.wa) await sendWhatsapp(pool, { to: m.wa, text: txt.whatsapp, dedupeKey: `wa:${x.key}` }, o.sendWa);
      }
    }
  }
  return sent;
}
