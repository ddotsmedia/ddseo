import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { KeywordMap, type KMap } from "@/components/keyword-map";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<KMap>(`/api/projects/${project}/keyword-map`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="keyword-map-page">
      <PageHeader title={x("Keyword map", "خريطة الكلمات")} sub={x("Group keywords into topics, pick the page that should rank for each, spot pages that compete, and write a content brief.", "اجمع الكلمات في مواضيع، واختر الصفحة التي يجب أن تتصدر لكل كلمة، واكتشف الصفحات المتنافسة، واكتب ملخص محتوى.")} />
      <KeywordMap org={org} project={project} locale={locale} data={data.data} canWrite={canWrite} />
    </section>
  );
}
