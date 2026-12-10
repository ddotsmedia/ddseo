import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { CHANGELOG } from "@/lib/site-content2";
import { PageTitle } from "@/components/site-ui";

const T = { en: "Changelog", ar: "سجل التغييرات" }, D = { en: "What changed in DDSEO, newest first.", ar: "ما الذي تغيّر في DDSEO، الأحدث أولًا." };
export const generateMetadata = seo("/changelog", T, D);

export default async function Changelog({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="max-w-2xl">
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <ol className="grid gap-4" data-testid="changelog">{CHANGELOG.map((c, i) => <li key={i} className="card"><time dateTime={c.date} className="text-xs text-[var(--muted)]" dir="ltr">{c.date}</time><h2 className="font-semibold">{t2(c.t, locale)}</h2><p className="text-sm">{t2(c.d, locale)}</p></li>)}</ol>
    </div>
  );
}
