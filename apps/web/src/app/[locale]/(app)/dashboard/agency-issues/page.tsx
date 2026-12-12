import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { AgencyIssues, type CrossData } from "@/components/agency-issues";

export default async function AgencyIssuesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org } = await resolveCtx();
  const res = org ? await apiGet<CrossData>(`/api/agency/cross-issues?lang=${locale}`, org) : null;
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Cross-client issues", "مشكلات مشتركة بين العملاء")} sub={x("The same problem on several client sites, with one shared fix guide. Pick the clients and create an action in each of their workspaces.", "المشكلة نفسها في عدة مواقع عملاء مع دليل إصلاح واحد. اختر العملاء وأنشئ إجراءً في مساحة كل منهم.")} />
      {res?.ok ? <AgencyIssues org={org!} locale={locale} data={res.data} canWrite /> : <p role="alert" className="text-[var(--danger)]">{x("Cross-client issues could not be loaded.", "تعذر تحميل المشكلات المشتركة.")}</p>}
    </section>
  );
}
