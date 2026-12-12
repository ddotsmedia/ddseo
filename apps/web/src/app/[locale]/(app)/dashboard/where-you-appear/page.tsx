import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { WhereView, type Where } from "@/components/visibility";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<Where>(`/api/projects/${project}/where-you-appear`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="where-you-appear-page">
      <PageHeader title={x("Where you can appear", "أين يمكنك الظهور")} sub={x("For each topic: do you show up on Google, Bing, Google AI Overviews, ChatGPT, Gemini, Claude, Perplexity and YouTube, and what is the evidence?", "لكل موضوع: هل تظهر في جوجل وبينج ونظرة الذكاء في جوجل وشات جي بي تي وجيميني وكلود وبيربليكسيتي ويوتيوب، وما الدليل؟")} />
      <WhereView org={org} project={project} locale={locale} data={data.data} />
    </section>
  );
}
