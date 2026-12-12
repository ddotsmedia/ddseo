import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ClarityForm } from "./clarity-form";

type Page = { url: string; sessions: number | null; rageClickPct: number | null; deadClickPct: number | null; quickbackPct: number | null; errorClickPct: number | null; avgScrollDepth: number | null };
type B = { connector: { id: string; status: string; lastOkAt: string | null; lastError: string | null } | null; pages: Page[] | null };

export default async function Behaviour({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const res = await apiGet<B>(`/api/projects/${project}/behaviour`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const b = res.data;
  const pct = (v: number | null) => (v === null ? "—" : `${v.toLocaleString(locale, { maximumFractionDigits: 1 })}%`);
  return (
    <section className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{ar ? "سلوك الزوار (Clarity)" : "Visitor behaviour (Clarity)"}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{ar ? "الصفحات التي يواجه فيها الزوار مشاكل: نقرات غاضبة ونقرات ميتة. تغطي آخر 3 أيام فقط." : "Pages where visitors struggle: rage clicks and dead clicks. Covers the last 3 days only."}</p>
      </div>
      <ClarityForm org={org} project={project} connectorId={b.connector && b.connector.status !== "needs_reauth" ? b.connector.id : undefined} ar={ar} />
      {b.connector?.status === "needs_reauth" && <p role="alert" className="text-sm text-[var(--danger)]">{ar ? "رفض Clarity الرمز. الصق رمزًا جديدًا." : "Clarity rejected the token. Paste a new one."}</p>}
      {b.pages === null ? <p className="text-sm text-[var(--muted)]">{ar ? "لا توجد بيانات بعد." : "No data yet."}</p> : (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]">{[ar ? "الصفحة" : "Page", ar ? "الجلسات" : "Sessions", ar ? "نقرات غاضبة" : "Rage clicks", ar ? "نقرات ميتة" : "Dead clicks", ar ? "ارتداد سريع" : "Quick back"].map((h) => <th key={h} className="py-1.5 text-start">{h}</th>)}</tr></thead>
          <tbody>{b.pages.map((p) => (
            <tr key={p.url} className="border-b border-[var(--border)]"><td className="max-w-[28rem] break-all py-1.5">{p.url}</td><td>{p.sessions ?? "—"}</td><td>{pct(p.rageClickPct)}</td><td>{pct(p.deadClickPct)}</td><td>{pct(p.quickbackPct)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="text-xs text-[var(--muted)]">{ar ? "النسب = حصة الجلسات التي حدث فيها السلوك. «—» تعني أن Clarity لم يُبلغ عنه." : "Percentages are the share of sessions with that behaviour. “—” means Clarity did not report it (not zero)."}</p>
    </section>
  );
}
