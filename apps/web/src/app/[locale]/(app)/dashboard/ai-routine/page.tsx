import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { AiRoutine, type Clarity, type Concepts, type Crawl, type RoutineData } from "@/components/ai-routine";

export default async function AiRoutinePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const orgs = await getOrgs();
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  const [routine, crawl, clarity, concepts] = org && project ? await Promise.all([
    apiGet<RoutineData>(`/api/projects/${project}/ai-routine`, org),
    apiGet<Crawl>(`/api/projects/${project}/ai/crawlers`, org),
    apiGet<Clarity>(`/api/projects/${project}/ai/brand-clarity`, org),
    apiGet<Concepts>(`/api/projects/${project}/ai/concept-gaps`, org),
  ]) : [null, null, null, null];
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("AI search routine", "روتين بحث الذكاء الاصطناعي")} sub={x("Weekly, monthly and quarterly checks for AI search. Automatic ticks come only from data DDSEO has observed.", "فحوصات أسبوعية وشهرية وربع سنوية لبحث الذكاء الاصطناعي. التعليم التلقائي يأتي فقط من بيانات رصدها DDSEO.")} />
      {org && project && routine?.ok && crawl?.ok && clarity?.ok
        ? <AiRoutine org={org} project={project} locale={locale} routine={routine.data} crawl={crawl.data} clarity={clarity.data} concepts={concepts?.ok ? concepts.data : null} canWrite={role !== undefined && role !== "client_viewer"} />
        : <p role="alert" className="text-[var(--danger)]">{x("The AI search routine could not load. Try again shortly.", "تعذّر تحميل روتين بحث الذكاء الاصطناعي. حاول لاحقًا.")}</p>}
    </section>
  );
}
