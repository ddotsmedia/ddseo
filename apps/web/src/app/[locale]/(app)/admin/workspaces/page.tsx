import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function Workspaces({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<Record<string, any>[]>("/api/admin/workspaces");
  const rows = r.ok ? r.data.map((w) => ({ ...w, id: w.orgId, kind: w.ownerWorkspace ? t("Owner workspace", "مساحة المالك") : "", licenceState: w.licence?.state, daysLeft: w.licence?.daysLeft ?? null, trialState: w.trial?.state ?? "", trialDays: w.trial?.state === "active" ? w.trial.daysLeft : null, projects: `${w.usage?.projects ?? "—"} / ${w.limits.projects}`, pages: `${w.usage?.crawledPagesPerMonth ?? "—"} / ${w.limits.crawledPagesPerMonth}`, keywords: `${w.usage?.trackedKeywords ?? "—"} / ${w.limits.trackedKeywords}`, prompts: `${w.usage?.aiPrompts ?? "—"} / ${w.limits.aiPrompts}` })) : [];
  const actions: RowAction[] = [
    { label: t("Suspend", "إيقاف"), path: "/api/admin/workspaces/{id}/suspend", confirm: t("Make this workspace read-only?", "جعل مساحة العمل للقراءة فقط؟"), danger: true, when: { field: "suspended", eq: false } },
    { label: t("Unsuspend", "إلغاء الإيقاف"), path: "/api/admin/workspaces/{id}/unsuspend", when: { field: "suspended", eq: true } },
    { label: t("Trial +7d", "تجربة +7 أيام"), path: "/api/admin/workspaces/{id}/trial/extend", body: { days: 7 }, undo: true, when: { field: "trialState", ne: "" } },
    { label: t("End trial", "إنهاء التجربة"), path: "/api/admin/workspaces/{id}/trial/end", confirm: t("End this trial now? The workspace drops to the free plan; data is kept.", "إنهاء التجربة الآن؟ تعود المساحة للخطة المجانية وتبقى البيانات."), danger: true, when: { field: "trialState", eq: "active" } },
    { label: "+30d", path: "/api/admin/workspaces/{id}/extend", body: { days: 30 }, undo: true, when: { field: "licenceState", ne: "none" } },
  ];
  return (
    <>
      <PageTitle sub={t("Usage is shown against the effective limits (licence limits plus any override).", "الاستخدام مقابل الحدود الفعلية (حدود الترخيص مع أي تعديل).")}>{t("Workspaces", "مساحات العمل")}</PageTitle>
      {r.ok ? <DataTable labels={tableLabels(locale)} rows={rows} actions={actions} filterKey="workspaces" bulk={[{ label: t("Extend selected 30 days", "تمديد المحدد 30 يوماً"), path: "/api/admin/workspaces/bulk-extend", body: { days: 30 } }]} cols={[
        { key: "name", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{id}` }, { key: "kind", label: t("Type", "النوع"), type: "badge" }, { key: "licenceState", label: t("Licence", "الترخيص"), type: "badge" }, { key: "daysLeft", label: t("Days left", "الأيام المتبقية"), type: "num" }, { key: "trialState", label: t("Trial", "التجربة"), type: "badge" }, { key: "trialDays", label: t("Trial days left", "أيام التجربة المتبقية"), type: "num" },
        { key: "projects", label: t("Projects", "المشاريع") }, { key: "pages", label: t("Pages / month", "صفحات / شهر") }, { key: "keywords", label: t("Keywords", "الكلمات") }, { key: "prompts", label: t("AI prompts", "أسئلة الذكاء") },
        { key: "spendMonthUsd", label: t("Spend (month)", "الإنفاق (الشهر)"), type: "usd" }, { key: "suspended", label: t("Suspended", "موقوف"), type: "bool" },
      ]} /> : <p role="alert" className="card">{t("Could not load workspaces.", "تعذر تحميل مساحات العمل.")}</p>}
    </>
  );
}
