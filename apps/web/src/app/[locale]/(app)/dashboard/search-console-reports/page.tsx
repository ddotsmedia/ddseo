import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { SearchConsoleReports, type ReportsData } from "@/components/search-console-reports";

export default async function SearchConsoleReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const data = await apiGet<ReportsData>(`/api/projects/${project}/search-console/reports`, org);
  return (
    <section className="grid max-w-5xl gap-4" data-testid="search-console-reports-page">
      <PageHeader title={x("Search Console reports", "تقارير Search Console")} sub={x("Discover, sitemaps, links, rich results, crawl stats from your logs, and manual actions. Each label shows where the data comes from; missing data is never shown as zero.", "Discover والخرائط والروابط والنتائج الغنية وإحصاءات الزحف من سجلاتك والإجراءات اليدوية. كل تسمية تبين مصدر البيانات؛ البيانات الناقصة لا تظهر صفرًا أبدًا.")} />
      {data.ok
        ? <SearchConsoleReports org={org} project={project} locale={locale} data={data.data} />
        : <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>}
    </section>
  );
}
