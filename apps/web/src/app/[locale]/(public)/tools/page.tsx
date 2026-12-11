import Link from "next/link";
import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { TOOLS } from "@/lib/site-content";
import { PageTitle } from "@/components/site-ui";
import { lp } from "@/lib/paths";

const T = { en: "Free SEO and AI-search tools", ar: "أدوات مجانية للسيو وبحث الذكاء الاصطناعي" }, D = { en: "Six free checks. No sign-up. Each one tells you what it observed and how sure we are.", ar: "ست فحوص مجانية بلا تسجيل. كل فحص يخبرك بما رصده ومدى ثقتنا به." };
export const generateMetadata = seo("/tools", T, D);

export default async function Tools({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div>
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="tools-grid">
        {TOOLS.map((t) => <li key={t.slug} className="card grid content-start gap-1"><Link href={`${lp(locale)}/tools/${t.slug}`} className="font-semibold hover:underline">{t2(t.title, locale)}</Link><p className="text-sm text-[var(--muted)]">{t2(t.desc, locale)}</p></li>)}
      </ul>
      <p className="mt-6 text-sm text-[var(--muted)]">{t2({ en: "Need the full picture? The free audit crawls up to 50 pages.", ar: "تريد الصورة الكاملة؟ الفحص المجاني يزحف حتى 50 صفحة." }, locale)} <Link className="underline" href={`${lp(locale)}/free-audit`}>{t2({ en: "Run a free audit", ar: "افحص موقعك مجانًا" }, locale)}</Link></p>
    </div>
  );
}
