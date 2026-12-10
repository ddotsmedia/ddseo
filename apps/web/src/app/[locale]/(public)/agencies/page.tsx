import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { AGENCIES as A } from "@/lib/site-content";
import { DraftBanner, PageTitle, StartCta } from "@/components/site-ui";

export const generateMetadata = seo("/agencies", A.title, A.intro);

export default async function Agencies({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-3xl">
      <DraftBanner locale={locale} />
      <PageTitle locale={locale} h={t2(A.title, locale)} sub={t2(A.intro, locale)} />
      <h2 className="text-xl font-semibold">{t2({ en: "Available now", ar: "متاح الآن" }, locale)}</h2>
      <ul className="mt-3 grid gap-2">{t2(A.now, locale).map((x) => <li key={x}>✓ {x}</li>)}</ul>
      <h2 className="mt-6 text-xl font-semibold">{t2({ en: "Not available yet", ar: "غير متاح بعد" }, locale)}</h2>
      <ul className="mt-3 grid gap-2 text-[var(--muted)]">{t2(A.soon, locale).map((x) => <li key={x}>○ {x}</li>)}</ul>
      <StartCta locale={locale} />
    </article>
  );
}
