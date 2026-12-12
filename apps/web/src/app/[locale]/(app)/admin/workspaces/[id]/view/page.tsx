import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

/** Read-only "view as": a server-rendered snapshot. No forms, no write calls; opening it is logged by the API. */
export default async function ViewAs({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<{ name: string; projects: Record<string, any>[] }>(`/api/admin/workspaces/${id}/view`);
  if (!r.ok) return <p role="alert" className="card">{t("Workspace not found.", "مساحة العمل غير موجودة.")}</p>;
  return (
    <>
      <div role="status" className="mb-4 rounded-lg border border-[var(--amber)] bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">{t(`Viewing "${r.data.name}" as its owner would. Read-only: nothing here can be changed, and this view was logged.`, `عرض "${r.data.name}" كما يراه مالكها. للقراءة فقط: لا يمكن تغيير أي شيء وقد تم تسجيل هذا العرض.`)}</div>
      <PageTitle sub={<Link className="underline" href={`${lp(locale)}/admin/workspaces/${id}`}>← {t("Back to workspace", "العودة للمساحة")}</Link>}>{r.data.name}</PageTitle>
      <DataTable labels={tableLabels(locale)} searchable={false} rows={r.data.projects.map((p) => ({ ...p, crawl: p.lastCrawl?.status ?? null, pages: p.lastCrawl?.pages_crawled ?? null, connectorList: (p.connectors ?? []).map((c: { provider: string; status: string }) => `${c.provider}: ${c.status}`).join(", ") }))} cols={[
        { key: "name", label: t("Project", "المشروع") }, { key: "domain", label: t("Domain", "النطاق") }, { key: "crawl", label: t("Last crawl", "آخر زحف"), type: "badge" }, { key: "pages", label: t("Pages", "الصفحات"), type: "num" }, { key: "keywords", label: t("Keywords", "الكلمات"), type: "num" }, { key: "connectorList", label: t("Connections", "الاتصالات") },
      ]} />
    </>
  );
}
