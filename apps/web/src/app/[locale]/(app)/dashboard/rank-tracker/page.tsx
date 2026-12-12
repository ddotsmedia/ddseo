import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { RankTracker, type Tracker } from "@/components/rank-tracker";

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params; setRequestLocale(locale);
  const sp = await searchParams;
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const f = { tag: sp.tag || undefined, set: sp.set || undefined, device: sp.device || undefined, engine: sp.engine || undefined };
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const [data, orgs] = await Promise.all([apiGet<Tracker>(`/api/projects/${project}/rank-tracker${qs ? `?${qs}` : ""}`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="rank-tracker-page">
      <PageHeader title={x("Rank tracker", "متتبع الترتيب")} sub={x("Watch where your pages rank for the keywords you care about, on phone and computer, in your city, over time.", "تابع ترتيب صفحاتك للكلمات التي تهمك، على الهاتف والحاسوب وفي مدينتك، عبر الزمن.")} />
      <RankTracker org={org} project={project} locale={locale} data={data.data} canWrite={canWrite} filters={f} />
    </section>
  );
}
