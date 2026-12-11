import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { GUIDES } from "@/lib/site-content2";
import { DraftBanner, StartCta } from "@/components/site-ui";
import { JsonLd } from "@/components/json-ld";
import { lp } from "@/lib/paths";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params; const g = GUIDES.find((x) => x.slug === slug);
  return g ? pageMeta(locale, `/resources/${slug}`, g.title, g.summary) : {};
}

export default async function Guide({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const g = GUIDES.find((x) => x.slug === slug);
  if (!g) notFound();
  return (
    <article className="max-w-2xl">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "Article", headline: t2(g.title, locale), inLanguage: locale, description: t2(g.summary, locale), publisher: { "@type": "Organization", name: "DDSEO" } }} />
      <DraftBanner locale={locale} />
      <p className="text-sm text-[var(--muted)]"><Link href={`${lp(locale)}/resources`} className="hover:underline">{t2({ en: "Guides", ar: "الأدلة" }, locale)}</Link></p>
      <h1 className="mt-2 text-3xl font-semibold">{t2(g.title, locale)}</h1>
      <p className="mt-3 text-[var(--muted)]">{t2(g.summary, locale)}</p>
      {g.sections.map((s) => <section key={s.h.en} className="mt-6"><h2 className="text-lg font-semibold">{t2(s.h, locale)}</h2><p className="mt-1">{t2(s.p, locale)}</p></section>)}
      <StartCta locale={locale} />
    </article>
  );
}
