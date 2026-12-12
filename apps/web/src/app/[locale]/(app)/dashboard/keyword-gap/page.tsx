import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { KeywordGap, type Info, type ListRow } from "@/components/keyword-intel";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [info, lists, orgs] = await Promise.all([apiGet<Info>(`/api/projects/${project}/keyword-intel`, org), apiGet<ListRow[]>(`/api/projects/${project}/keyword-lists`, org), getOrgs()]);
  if (!info.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  void orgs;
  return (
    <section className="grid max-w-6xl gap-4" data-testid="keyword-gap-page">
      <PageHeader title={x("Keyword gap", "فجوة الكلمات المفتاحية")} sub={x("Compare your site with up to 4 rivals: keywords they win that you miss, where you are weak, strong or equal.", "قارن موقعك مع 4 منافسين: كلمات يكسبونها وتفوتك، وأين أنت ضعيف أو قوي أو متساوٍ.")} />
      <KeywordGap org={org} project={project} locale={locale} info={info.data} lists={lists.ok ? lists.data : []} />
    </section>
  );
}
