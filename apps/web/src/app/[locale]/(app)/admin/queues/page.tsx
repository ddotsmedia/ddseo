import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable, PageAction, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

type Q = { name: string; waiting?: number; active?: number; delayed?: number; failed?: number; completed?: number; paused?: boolean };

export default async function Queues({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const r = await apiGet<{ queues: Q[]; stuckCrawls: Record<string, unknown>[] }>("/api/admin/queues");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load queues. Is Redis reachable?", "تعذر تحميل الطوابير. هل Redis متاح؟")}</p>;
  const failed = await Promise.all(r.data.queues.filter((q) => (q.failed ?? 0) > 0).map(async (q) => { const f = await apiGet<Record<string, unknown>[]>(`/api/admin/queues/${q.name}/failed`); return { q: q.name, jobs: f.ok ? f.data : [] }; }));
  const jobActions = (q: string): RowAction[] => [{ label: t("Retry", "إعادة"), path: `/api/admin/queues/${q}/jobs/{id}/retry` }, { label: t("Remove", "حذف"), path: `/api/admin/queues/${q}/jobs/{id}/remove`, confirm: t("Remove this failed job?", "حذف هذه المهمة الفاشلة؟"), danger: true }];
  return (
    <>
      <PageTitle>{t("Jobs and queues", "المهام والطوابير")}</PageTitle>
      <div className="grid gap-3 md:grid-cols-2">
        {r.data.queues.map((q) => (
          <div key={q.name} className="card">
            <div className="flex items-center justify-between"><h2 className="font-mono text-sm font-medium">{q.name}</h2>{q.paused && <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-xs text-[var(--warn)]">{t("Paused", "متوقفة")}</span>}</div>
            {q.waiting === undefined ? <p className="mt-2 text-sm text-[var(--muted)]">{t("Not reachable.", "غير متاح.")}</p> : (
              <dl className="mt-2 grid grid-cols-5 gap-2 text-center text-sm">{([["waiting", t("Waiting", "منتظرة")], ["active", t("Active", "نشطة")], ["delayed", t("Delayed", "مؤجلة")], ["failed", t("Failed", "فاشلة")], ["completed", t("Done", "منجزة")]] as const).map(([k, l]) => <div key={k}><dt className="text-xs text-[var(--muted)]">{l}</dt><dd className="text-lg font-semibold">{q[k]}</dd></div>)}</dl>
            )}
            <div className="mt-3">{q.paused ? <PageAction label={t("Resume", "استئناف")} path={`/api/admin/queues/${q.name}/resume`} /> : <PageAction label={t("Pause", "إيقاف مؤقت")} path={`/api/admin/queues/${q.name}/pause`} confirm={t("Pause this queue? Jobs stop being processed.", "إيقاف الطابور؟ ستتوقف معالجة المهام.")} danger />}</div>
          </div>
        ))}
      </div>
      {failed.map((f) => (<div key={f.q}><h2 className="mb-2 mt-6 font-medium">{t("Failed jobs", "مهام فاشلة")}: <span className="font-mono text-sm">{f.q}</span></h2><DataTable labels={L} searchable={false} rows={f.jobs} actions={jobActions(f.q)} cols={[{ key: "id", label: "ID", type: "mono" }, { key: "name", label: t("Job", "المهمة") }, { key: "reason", label: t("Reason", "السبب") }, { key: "attempts", label: t("Attempts", "المحاولات"), type: "num" }]} /></div>))}
      <h2 className="mb-2 mt-6 font-medium">{t("Stuck crawls (no progress for 10 minutes)", "عمليات زحف عالقة (دون تقدم 10 دقائق)")}</h2>
      <DataTable labels={L} searchable={false} rows={r.data.stuckCrawls} cols={[{ key: "workspace", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{orgId}` }, { key: "started_at", label: t("Started", "البدء"), type: "datetime" }, { key: "last_progress_at", label: t("Last progress", "آخر تقدم"), type: "datetime" }]} />
    </>
  );
}
