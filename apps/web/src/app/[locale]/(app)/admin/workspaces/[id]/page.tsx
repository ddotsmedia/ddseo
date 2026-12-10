import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { PageTitle, Stat, fmtUsd, tableLabels, tx } from "@/components/admin-server";
import { DataTable, LimitsForm, PageAction } from "@/components/admin-ui";

export default async function WorkspaceDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const r = await apiGet<Record<string, any>>(`/api/admin/workspaces/${id}`);
  if (!r.ok) return <p role="alert" className="card">{t("Workspace not found.", "مساحة العمل غير موجودة.")}</p>;
  const w = r.data;
  return (
    <>
      <PageTitle sub={<Link className="underline" href={`/${locale}/admin/workspaces`}>← {t("All workspaces", "كل المساحات")}</Link>}>{w.name}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Licence", "الترخيص")} value={w.licence.state} hint={w.licence.daysLeft != null ? `${w.licence.daysLeft} ${t("days left", "يوم متبقٍ")}` : undefined} />
        <Stat label={t("Members", "الأعضاء")} value={w.members.length} />
        <Stat label={t("Spend this month", "إنفاق الشهر")} value={fmtUsd(w.spendMonthUsd)} />
        <Stat label={t("Status", "الحالة")} value={w.suspended ? t("Suspended (read-only)", "موقوف (قراءة فقط)") : t("Active", "نشط")} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {w.suspended ? <PageAction label={t("Unsuspend", "إلغاء الإيقاف")} path={`/api/admin/workspaces/${id}/unsuspend`} /> : <PageAction label={t("Suspend", "إيقاف")} path={`/api/admin/workspaces/${id}/suspend`} confirm={t("Make this workspace read-only?", "جعل مساحة العمل للقراءة فقط؟")} danger />}
        {w.licence.state !== "none" && <PageAction label={t("Extend licence +30 days", "تمديد الترخيص 30 يوماً")} path={`/api/admin/workspaces/${id}/extend`} body={{ days: 30 }} />}
        <Link className="btn btn-ghost" href={`/${locale}/admin/workspaces/${id}/view`}>{t("View as (read-only)", "عرض كمستخدم (قراءة فقط)")}</Link>
      </div>
      <h2 className="mb-2 mt-6 font-medium">{t("Limits", "الحدود")}</h2>
      <LimitsForm orgId={id} limits={w.limits} overrides={w.limitOverrides} labels={{ save: t("Save limits", "حفظ الحدود"), saved: t("Saved.", "تم الحفظ."), reset: t("Reset to licence limits", "إعادة لحدود الترخيص"), hint: t("An asterisk marks a value overridden for this workspace. Limits apply only while a licence is active.", "النجمة تعني قيمة معدّلة لهذه المساحة. تسري الحدود أثناء نشاط الترخيص فقط."), names: { projects: t("Projects", "المشاريع"), crawledPagesPerMonth: t("Pages / month", "صفحات / شهر"), trackedKeywords: t("Keywords", "الكلمات"), aiPrompts: t("AI prompts", "أسئلة الذكاء") } }} />
      <h2 className="mb-2 mt-6 font-medium">{t("Members", "الأعضاء")}</h2>
      <DataTable labels={L} searchable={false} rows={w.members} cols={[{ key: "email", label: "Email", href: `/${locale}/admin/users/{user_id}` }, { key: "role", label: t("Role", "الدور"), type: "badge" }]} />
      <h2 className="mb-2 mt-6 font-medium">{t("Projects", "المشاريع")}</h2>
      <DataTable labels={L} searchable={false} rows={w.projects} cols={[{ key: "name", label: t("Name", "الاسم") }, { key: "domain", label: t("Domain", "النطاق") }, { key: "last_crawl_status", label: t("Last crawl", "آخر زحف"), type: "badge" }, { key: "archived_at", label: t("Archived", "مؤرشف"), type: "date" }]} />
      <h2 className="mb-2 mt-6 font-medium">{t("Recent crawls", "عمليات الزحف الأخيرة")}</h2>
      <DataTable labels={L} searchable={false} rows={w.recentCrawls} cols={[{ key: "created_at", label: t("Started", "البدء"), type: "datetime" }, { key: "status", label: t("Status", "الحالة"), type: "badge" }, { key: "pages_crawled", label: t("Pages", "الصفحات"), type: "num" }, { key: "failure_reason", label: t("Reason", "السبب") }]} />
      <h2 className="mb-2 mt-6 font-medium">{t("Provider spend this month", "إنفاق المزوّدين هذا الشهر")}</h2>
      <DataTable labels={L} searchable={false} rows={w.providerSpend} cols={[{ key: "provider", label: t("Provider", "المزوّد") }, { key: "usd", label: "USD", type: "usd" }]} />
    </>
  );
}
