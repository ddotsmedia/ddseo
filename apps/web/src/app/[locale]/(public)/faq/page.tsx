import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { FAQ } from "@/lib/site-content2";
import { DraftBanner, PageTitle } from "@/components/site-ui";
import { JsonLd } from "@/components/json-ld";

const T = { en: "Frequently asked questions", ar: "الأسئلة الشائعة" }, D = { en: "Straight answers about DDSEO, the free plan, AI search and your data.", ar: "إجابات مباشرة عن DDSEO والخطة المجانية وبحث الذكاء الاصطناعي وبياناتك." };
export const generateMetadata = seo("/faq", T, D);

export default async function Faq({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="max-w-2xl">
      {/* FAQPage markup is for machine readability only; we make no claim about rich results. */}
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", inLanguage: locale, mainEntity: FAQ.map((f) => ({ "@type": "Question", name: t2(f.q, locale), acceptedAnswer: { "@type": "Answer", text: t2(f.a, locale) } })) }} />
      <DraftBanner locale={locale} />
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <div className="grid gap-2" data-testid="faq-list">{FAQ.map((f) => <details key={f.q.en} className="card"><summary className="cursor-pointer font-medium">{t2(f.q, locale)}</summary><p className="mt-2 text-sm">{t2(f.a, locale)}</p></details>)}</div>
    </div>
  );
}
