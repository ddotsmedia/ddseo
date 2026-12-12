import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { MigrationTool } from "@/components/p2-tools";

export default async function Migration({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const runs = await apiGet<{ id: string; status: string; pages_crawled: number; created_at: string }[]>(`/api/projects/${project}/crawl-runs`, org);
  return (
    <section className="grid max-w-5xl gap-4">
      <PageHeader title={x("Site migration assistant", "مساعد نقل الموقع")} sub={x("Moving to a new address or platform? Map every old page to its new page and check nothing was lost.", "تنقل إلى عنوان أو منصة جديدة؟ طابِق كل صفحة قديمة بصفحتها الجديدة وتأكد أنه لم يضِع شيء.")} />
      {runs.ok ? <MigrationTool org={org} project={project} locale={locale} runs={runs.data} /> : <p role="alert" className="text-[var(--danger)]">{x("Crawls could not be loaded. Try again shortly.", "تعذر تحميل الزحوفات. حاول مجددًا بعد قليل.")}</p>}
    </section>
  );
}
