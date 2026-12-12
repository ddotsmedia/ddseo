import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { FixList } from "@/components/c4a";

export default async function FixesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const orgs = await getOrgs();
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  const [cwv, dup] = org && project ? await Promise.all([
    apiGet<Parameters<typeof FixList>[0]["cwv"]>(`/api/projects/${project}/cwv-fixes?lang=${locale}`, org),
    apiGet<Parameters<typeof FixList>[0]["duplicates"]>(`/api/projects/${project}/fix-queue?kind=canonical`, org),
  ]) : [null, null];
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Speed and duplicate fixes", "إصلاحات السرعة والتكرار")} sub={x("Ordered speed fixes per page with estimated savings, and one canonical target per duplicate group.", "إصلاحات سرعة مرتبة لكل صفحة مع توفير تقديري، ورابط معياري واحد لكل مجموعة مكررة.")} />
      {org && project && cwv?.ok && dup?.ok ? <FixList org={org} project={project} locale={locale} cwv={cwv.data} duplicates={dup.data} canWrite={role !== undefined && role !== "client_viewer"} /> : <p role="alert" className="text-[var(--danger)]">{x("Fixes could not be loaded.", "تعذر تحميل الإصلاحات.")}</p>}
    </section>
  );
}
