import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { t2 } from "@/lib/public-content";
import { AddKpi, ArchiveKpi } from "./kpi-forms";

type Def = { key: string; en: string; ar: string; unit: "count" | "rate" };
type Kpi = { id: string; metric: string; direction: string; target: number; baseline: number | null; current: number | null; denominator: number | null; state: string; pct: number | null; due_date: string | null };
type Outcome = { id: string; title: string; ruleId: string | null; verifiedAt: string; status: string; daysObservedAfter: number; windowDays: number; before: { days: number; avgPerDay: number | null }; after: { days: number; avgPerDay: number | null }; changePct: number | null; label: string };

const STATE: Record<string, { en: string; ar: string }> = {
  met: { en: "Target met", ar: "تحقق الهدف" }, in_progress: { en: "In progress", ar: "قيد التقدم" }, behind: { en: "Behind (past due)", ar: "متأخر (تجاوز الموعد)" },
  no_data: { en: "No data yet", ar: "لا بيانات بعد" }, no_baseline: { en: "No starting value", ar: "لا قيمة ابتدائية" },
};
const OUT: Record<string, { en: string; ar: string }> = { observing: { en: "Observing", ar: "قيد المراقبة" }, evaluated: { en: "Evaluated", ar: "تم التقييم" }, no_data: { en: "Not enough data", ar: "بيانات غير كافية" } };

export default async function Kpis({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx();
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  if (!org || !project) return <p className="text-[var(--muted)]">{L("Create a project first.", "أنشئ مشروعًا أولًا.")}</p>;
  const [k, o, defs] = await Promise.all([apiGet<Kpi[]>(`/api/projects/${project}/kpis`, org), apiGet<Outcome[]>(`/api/projects/${project}/outcomes`, org), apiGet<Def[]>("/api/kpi-metrics", org)]);
  const D: Record<string, Def> = Object.fromEntries((defs.ok ? defs.data : []).map((d) => [d.key, d]));
  const val = (m: string, v: number | null) => (v === null ? "—" : D[m]?.unit === "rate" ? `${(v * 100).toFixed(0)}%` : v.toLocaleString(locale));
  return (
    <section className="grid gap-6">
      <h1 className="text-2xl font-semibold">{L("Goals and outcomes", "الأهداف والنتائج")}</h1>
      <div className="grid gap-3">
        <h2 className="font-medium">{L("KPI targets", "أهداف KPI")}</h2>
        {!k.ok ? <p role="alert" className="text-[var(--danger)]">{L("Could not load targets. Try again shortly.", "تعذّر تحميل الأهداف. حاول لاحقًا.")}</p>
          : k.data.length === 0 ? <p className="card text-[var(--muted)]">{L("No targets yet. Add one below; its starting value is recorded now.", "لا أهداف بعد. أضف هدفًا أدناه وتُسجَّل قيمته الابتدائية الآن.")}</p>
          : <ul className="grid gap-3">{k.data.map((x) => (
            <li key={x.id} className="card grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{D[x.metric] ? t2(D[x.metric]!, locale) : x.metric}</span><ArchiveKpi org={org} id={x.id} label={L("Remove", "إزالة")} /></div>
              <div className="text-sm text-[var(--muted)]">{L("Start", "البداية")} {val(x.metric, x.baseline)} → {L("now", "الآن")} <span className="text-[var(--foreground)]">{val(x.metric, x.current)}</span>{x.denominator ? ` (${x.denominator} ${L("answers/keywords", "إجابة/كلمة")})` : ""} → {L("target", "الهدف")} {val(x.metric, x.target)}{x.due_date ? ` · ${x.due_date}` : ""}</div>
              <div className="h-2 overflow-hidden rounded bg-[var(--border)]" role="progressbar" aria-label={D[x.metric] ? t2(D[x.metric]!, locale) : x.metric} aria-valuenow={x.pct === null ? undefined : Math.round(x.pct * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-[var(--accent)]" style={{ width: `${Math.round((x.pct ?? 0) * 100)}%` }} /></div>
              <div className="text-xs">{t2(STATE[x.state] ?? { en: x.state, ar: x.state }, locale)}{x.pct !== null ? ` · ${Math.round(x.pct * 100)}%` : ""}</div>
            </li>))}</ul>}
        <AddKpi org={org} project={project} locale={locale} metrics={(defs.ok ? defs.data : []).map((m) => ({ key: m.key, label: t2(m, locale), rate: m.unit === "rate" }))} />
      </div>
      <div className="grid gap-3">
        <h2 className="font-medium">{L("Action outcomes", "نتائج الإجراءات")}</h2>
        <p className="text-sm text-[var(--muted)]">{L("Average daily search clicks in the 28 days before vs after a fix was verified. This is an association over time, not proven cause.", "متوسط النقرات اليومية في 28 يومًا قبل مقابل بعد التحقق من الإصلاح. هذا ارتباط عبر الزمن وليس سببًا مثبتًا.")}</p>
        {!o.ok ? null : o.data.length === 0 ? <p className="card text-[var(--muted)]">{L("No verified actions yet.", "لا إجراءات محقَّقة بعد.")}</p>
          : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{L("Action", "الإجراء")}</th><th className="p-2 text-start">{L("Verified", "تم التحقق")}</th><th className="p-2 text-start">{L("Status", "الحالة")}</th><th className="p-2 text-start">{L("Clicks/day before → after", "نقرات/يوم قبل ← بعد")}</th><th className="p-2 text-start">{L("Change", "التغير")}</th></tr></thead>
            <tbody>{o.data.map((a) => (<tr key={a.id} className="border-b border-[var(--border)]">
              <td className="p-2">{a.title}</td><td className="p-2">{a.verifiedAt.slice(0, 10)}</td>
              <td className="p-2">{t2(OUT[a.status] ?? { en: a.status, ar: a.status }, locale)}{a.status === "observing" ? ` (${a.daysObservedAfter}/${a.windowDays})` : ""}</td>
              <td className="p-2">{a.before.avgPerDay === null ? "—" : a.before.avgPerDay.toFixed(1)} → {a.after.avgPerDay === null || a.status === "no_data" ? "—" : a.after.avgPerDay.toFixed(1)}</td>
              <td className="p-2">{a.changePct === null ? "—" : `${a.changePct > 0 ? "+" : ""}${(a.changePct * 100).toFixed(0)}%`}</td></tr>))}</tbody></table></div>}
      </div>
    </section>
  );
}
