import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { AeoView, type Aeo } from "@/components/visibility";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<Aeo>(`/api/projects/${project}/aeo`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="aeo-page">
      <PageHeader title={x("Answer engine optimisation (AEO)", "تحسين الإجابات (AEO)")} sub={x("See the questions people ask, where you can win a featured snippet, whether Google's AI Overviews mention you, and which pages are ready to be quoted.", "اعرف الأسئلة التي يطرحها الناس، وأين تفوز بمقتطف مميّز، وهل تذكرك نظرة الذكاء الاصطناعي في جوجل، وأي الصفحات جاهزة لتُقتبس.")} />
      <AeoView org={org} project={project} locale={locale} data={data.data} />
    </section>
  );
}
