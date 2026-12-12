import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { MonitorPanel, type MonitorData } from "@/components/p2-monitor";

export default async function Monitor({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<MonitorData>(`/api/projects/${project}/monitor`, org);
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Site monitor and uptime", "مراقبة الموقع والتوفّر")} sub={x("Get told when something important on your own site changes or goes down.", "اعرف عندما يتغيّر شيء مهم في موقعك أو يتوقف.")} />
      {res.ok ? <MonitorPanel org={org} project={project} locale={locale} data={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("The monitor could not be loaded. Try again shortly.", "تعذر تحميل المراقبة. حاول مجددًا بعد قليل.")}</p>}
    </section>
  );
}
