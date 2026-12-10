import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { UAE as U } from "@/lib/site-content";
import { DraftBanner, PageTitle, StartCta } from "@/components/site-ui";

export const generateMetadata = seo("/uae-gcc", U.title, U.intro);

export default async function Uae({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-3xl">
      <DraftBanner locale={locale} />
      <PageTitle locale={locale} h={t2(U.title, locale)} sub={t2(U.intro, locale)} />
      <ul className="grid gap-3 sm:grid-cols-2">{U.points.map((p) => <li key={p.t.en} className="card grid content-start gap-1"><h2 className="font-semibold">{t2(p.t, locale)}</h2><p className="text-sm">{t2(p.d, locale)}</p></li>)}</ul>
      <StartCta locale={locale} />
    </article>
  );
}
