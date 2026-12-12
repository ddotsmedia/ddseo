import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { VisibilityView, type Vis } from "@/components/visibility";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<Vis>(`/api/projects/${project}/search-visibility`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="search-visibility-page">
      <PageHeader title={x("Search visibility", "ظهورك في البحث")} sub={x("Google rankings, Google AI Overviews and AI assistant answers side by side for each topic. No single score, so you can see what is really happening.", "ترتيب جوجل ونظرة الذكاء الاصطناعي في جوجل وإجابات المساعدات جنبًا إلى جنب لكل موضوع. بلا درجة واحدة لترى ما يحدث فعلًا.")} />
      <VisibilityView org={org} project={project} locale={locale} data={data.data} />
    </section>
  );
}
