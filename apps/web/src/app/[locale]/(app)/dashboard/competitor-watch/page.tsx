import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { CompetitorWatchView, type WatchData } from "@/components/p2-tools";

export default async function CompetitorWatch({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<WatchData>(`/api/projects/${project}/competitor-watch`, org);
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Competitor watch", "مراقبة المنافسين")} sub={x("What your competitors published, how they moved and where AI now cites them.", "ما نشره منافسوك وكيف تحركوا وأين تقتبسهم الإجابات الآن.")} />
      {res.ok ? <CompetitorWatchView org={org} project={project} locale={locale} data={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>}
    </section>
  );
}
