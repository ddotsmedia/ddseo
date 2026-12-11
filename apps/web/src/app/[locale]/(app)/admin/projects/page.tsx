import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function Projects({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<Record<string, unknown>[]>("/api/admin/projects");
  const actions: RowAction[] = [
    { label: t("Re-run crawl", "إعادة الزحف"), path: "/api/admin/projects/{orgId}/{id}/recrawl", confirm: t("Start a new crawl (100 pages) now?", "بدء زحف جديد (100 صفحة) الآن؟"), when: { field: "archived_at", eq: null } },
    { label: t("Archive", "أرشفة"), path: "/api/admin/projects/{orgId}/{id}/archive", confirm: t("Archive this project?", "أرشفة هذا المشروع؟"), danger: true, when: { field: "archived_at", eq: null } },
  ];
  return (
    <>
      <PageTitle>{t("Projects", "المشاريع")}</PageTitle>
      {r.ok ? <DataTable labels={tableLabels(locale)} rows={r.data} actions={actions} cols={[
        { key: "domain", label: t("Domain", "النطاق") }, { key: "workspace", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{orgId}` }, { key: "last_status", label: t("Last crawl", "آخر زحف"), type: "badge" },
        { key: "last_crawl_at", label: t("When", "متى"), type: "datetime" }, { key: "failures_30d", label: t("Failures (30d)", "إخفاقات (30 يوماً)"), type: "num" }, { key: "last_failure", label: t("Last failure", "آخر إخفاق") }, { key: "archived_at", label: t("Archived", "مؤرشف"), type: "date" },
      ]} /> : <p role="alert" className="card">{t("Could not load projects.", "تعذر تحميل المشاريع.")}</p>}
    </>
  );
}
