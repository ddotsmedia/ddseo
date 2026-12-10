import { seo } from "@/lib/seo";
import { PlanCard } from "@/components/public-sections";
import { t2 } from "@/lib/public-content";

export const generateMetadata = seo("/pricing", { en: "Pricing: free plan and Growth", ar: "الأسعار: الخطة المجانية وGrowth" }, { en: "Start free with no card. A licence key upgrades you to Growth for 90 days.", ar: "ابدأ مجانًا بلا بطاقة. ومفتاح الترخيص يرقّيك إلى Growth لمدة 90 يومًا." });

export default async function Pricing({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="grid max-w-4xl gap-6">
      <h1 className="text-3xl font-semibold">{t2({ en: "Pricing", ar: "الأسعار" }, locale)}</h1>
      <PlanCard locale={locale} />
      <p className="text-sm text-[var(--muted)]">{t2({ en: "Limits are checked on our servers, so what you see here is what you get. Paid plans are not available yet; the free plan and the 90-day Growth key are.", ar: "تُفحص الحدود على خوادمنا، فما تراه هنا هو ما تحصل عليه. الخطط المدفوعة غير متاحة بعد؛ المتاح هو الخطة المجانية ومفتاح Growth لمدة 90 يوماً." }, locale)}</p>
    </div>
  );
}
