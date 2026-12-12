import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { CitationsView, type Citations } from "@/components/visibility";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<Citations>(`/api/projects/${project}/citation-opportunities`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="citation-opps-page">
      <PageHeader title={x("AI citation opportunities", "فرص الذكر في إجابات الذكاء الاصطناعي")} sub={x("Websites that AI assistants link to for your topics where you are not linked: a list to reach out to.", "مواقع تربط بها المساعدات في مواضيعك ولا تربط بك: قائمة للتواصل معها.")} />
      <CitationsView org={org} project={project} locale={locale} data={data.data} canWrite={canWrite} />
    </section>
  );
}
