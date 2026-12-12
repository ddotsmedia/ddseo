import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { OpportunityList, type OppData } from "@/components/p2-tools";

export default async function Opportunities({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<OppData>(`/api/projects/${project}/opportunities`, org);
  return (
    <section className="grid max-w-5xl gap-4">
      <PageHeader title={x("Opportunities", "الفرص")} sub={x("Where moving up would bring the most extra clicks (estimated).", "أين يجلب الارتقاء أكبر عدد من النقرات الإضافية (تقديري).")} />
      {res.ok ? <OpportunityList org={org} project={project} locale={locale} data={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>}
    </section>
  );
}
