import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { MergePlanner } from "@/components/p1-misc";

export default async function MergePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const orgs = await getOrgs();
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  const res = org && project ? await apiGet<Parameters<typeof MergePlanner>[0]["plans"]>(`/api/projects/${project}/merge-plans`, org) : null;
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Merge planner", "مخطط الدمج")} sub={x("Pages that compete for the same searches or repeat each other, with a suggested page to keep.", "صفحات تتنافس على نفس عمليات البحث أو تكرر بعضها مع اقتراح الصفحة التي تُبقيها.")} />
      {org && project && res?.ok ? <MergePlanner org={org} project={project} locale={locale} plans={res.data} canWrite={role !== undefined && role !== "client_viewer"} /> : <p role="alert" className="text-[var(--danger)]">{x("Merge plans could not be loaded.", "تعذر تحميل خطط الدمج.")}</p>}
    </section>
  );
}
