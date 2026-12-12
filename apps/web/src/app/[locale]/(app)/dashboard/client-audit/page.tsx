import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { ClientAuditView } from "@/components/c4a";

export default async function ClientAuditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const res = org && project ? await apiGet<Parameters<typeof ClientAuditView>[0]["audit"]>(`/api/projects/${project}/client-audit?lang=${locale}`, org) : null;
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Client audit in 6 steps", "تدقيق العميل في 6 خطوات")} sub={x("Crawl, speed, titles, content gaps, links and the action plan. Each step shows its status, top issues and one fix. No overall score.", "الزحف والسرعة والعناوين وفجوات المحتوى والروابط وخطة العمل. كل خطوة تعرض حالتها وأهم المشكلات وإصلاحاً واحداً. بلا درجة إجمالية.")} />
      {res?.ok ? <ClientAuditView locale={locale} audit={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("The audit could not be loaded.", "تعذر تحميل التدقيق.")}</p>}
    </section>
  );
}
