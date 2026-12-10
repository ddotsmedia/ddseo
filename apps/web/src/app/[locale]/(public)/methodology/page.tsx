import { seo } from "@/lib/seo";
import { METHODOLOGY, t2 } from "@/lib/public-content";

export const generateMetadata = seo("/methodology", { en: "Methodology", ar: "المنهجية" }, { en: "How DDSEO produces and labels its numbers.", ar: "كيف ينتج DDSEO أرقامه ويصنّفها." });

export default async function Methodology({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-2xl">
      <h1 className="text-3xl font-semibold">{t2(METHODOLOGY.title, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2(METHODOLOGY.intro, locale)}</p>
      {METHODOLOGY.sections.map((s) => (<section key={s.h.en} className="mt-6"><h2 className="text-lg font-semibold">{t2(s.h, locale)}</h2><p className="mt-1">{t2(s.p, locale)}</p></section>))}
    </article>
  );
}
