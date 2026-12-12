import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { TeamManager, type TeamData } from "@/components/p1-team";

export default async function Team({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org } = await resolveCtx();
  const res = org ? await apiGet<TeamData>("/api/team", org) : null;
  return (
    <section className="grid max-w-3xl gap-4">
      <PageHeader title={x("Team", "الفريق")} sub={x("Invite colleagues and clients and choose what each person can do.", "ادعُ زملاءك وعملاءك وحدّد ما يستطيع كل شخص فعله.")} />
      {org && res?.ok ? <TeamManager org={org} locale={locale} data={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("Team could not be loaded. Try again shortly.", "تعذر تحميل الفريق. حاول مجددًا بعد قليل.")}</p>}
    </section>
  );
}
