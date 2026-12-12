import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { ReferralPanel, type ReferralData } from "@/components/p2-misc";

export default async function Referral({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{x("No workspace yet.", "لا توجد مساحة عمل بعد.")}</p>;
  const res = await apiGet<ReferralData>("/api/referral", org);
  return (
    <section className="grid max-w-3xl gap-4">
      <PageHeader title={x("Invite a company", "ادعُ شركة")} sub={x("Earn 30 extra licence days for every company that redeems a key.", "اكسب 30 يومًا إضافيًا على ترخيصك عن كل شركة تستخدم مفتاحًا.")} />
      {res.ok ? <ReferralPanel org={org} locale={locale} data={res.data} /> : <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>}
    </section>
  );
}
