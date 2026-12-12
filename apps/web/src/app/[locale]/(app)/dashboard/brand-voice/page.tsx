import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { BrandVoiceForm } from "@/components/p1-misc";

export default async function VoicePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const res = org && project ? await apiGet<{ voice: Parameters<typeof BrandVoiceForm>[0]["initial"] }>(`/api/projects/${project}/brand-voice`, org) : null;
  return (
    <section className="grid gap-4">
      <PageHeader title={x("Brand voice check", "فحص صوت العلامة")} sub={x("Set your voice rules once. AI drafts, title options and any text you paste are checked against them.", "حدّد قواعد صوتك مرة واحدة. تُفحص مسودات الذكاء وخيارات العناوين وأي نص تلصقه وفقها.")} />
      {org && project && res?.ok ? <BrandVoiceForm org={org} project={project} locale={locale} initial={res.data.voice} /> : <p role="alert" className="text-[var(--danger)]">{x("Brand voice could not be loaded.", "تعذر تحميل صوت العلامة.")}</p>}
    </section>
  );
}
