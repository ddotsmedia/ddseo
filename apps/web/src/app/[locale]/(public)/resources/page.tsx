import Link from "next/link";
import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { GUIDES } from "@/lib/site-content2";
import { DraftBanner, PageTitle } from "@/components/site-ui";
import { NewsletterForm } from "@/components/site-forms";
import { lp } from "@/lib/paths";

const T = { en: "Guides and resources", ar: "الأدلة والموارد" }, D = { en: "Plain-language guides on SEO, answer engines and AI search, in English and Arabic.", ar: "أدلة بلغة بسيطة عن السيو ومحركات الإجابة وبحث الذكاء الاصطناعي، بالإنجليزية والعربية." };
export const generateMetadata = seo("/resources", T, D);

export default async function Resources({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div>
      <DraftBanner locale={locale} />
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <ul className="grid gap-3 sm:grid-cols-2" data-testid="guide-list">
        {GUIDES.map((g) => <li key={g.slug} className="card grid content-start gap-1"><Link href={`${lp(locale)}/resources/${g.slug}`} className="font-semibold hover:underline">{t2(g.title, locale)}</Link><p className="text-sm text-[var(--muted)]">{t2(g.summary, locale)}</p></li>)}
        <li className="card grid content-start gap-1"><Link href={`${lp(locale)}/old-vs-new-seo`} className="font-semibold hover:underline">{t2({ en: "Old SEO vs new SEO", ar: "السيو القديم والجديد" }, locale)}</Link><p className="text-sm text-[var(--muted)]">{t2({ en: "From ranking to being the answer: four steps.", ar: "من الترتيب إلى أن تكون الإجابة: أربع خطوات." }, locale)}</p></li>
        <li className="card grid content-start gap-1"><Link href={`${lp(locale)}/changelog`} className="font-semibold hover:underline">{t2({ en: "What is new (changelog)", ar: "الجديد (سجل التغييرات)" }, locale)}</Link><p className="text-sm text-[var(--muted)]">{t2({ en: "Every release in plain words.", ar: "كل إصدار بكلمات بسيطة." }, locale)}</p></li>
      </ul>
      <div className="card mt-8 max-w-xl p-4"><NewsletterForm /></div>
    </div>
  );
}
