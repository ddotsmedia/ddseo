import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { AgencyManager, type AgencyData } from "@/components/p1-team";

export default async function Agency({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const res = org ? await apiGet<AgencyData>("/api/agency", org) : null;
  return (
    <section className="grid max-w-3xl gap-4">
      <PageHeader title={x("Agency", "الوكالة")} sub={x("Client workspaces, white-label reports and read-only links for clients.", "مساحات العملاء وتقارير بعلامتك وروابط قراءة فقط للعملاء.")} />
      {org && res?.ok ? <AgencyManager org={org} locale={locale} data={res.data} projectId={project} /> : <p role="alert" className="text-red-600">{x("Agency settings could not be loaded.", "تعذر تحميل إعدادات الوكالة.")}</p>}
    </section>
  );
}
