import Link from "next/link";
import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { CLASSES, NEVER, SOURCES } from "@/lib/site-content";
import { PageTitle } from "@/components/site-ui";
import { lp } from "@/lib/paths";

const T = { en: "Data sources and methodology", ar: "مصادر البيانات والمنهجية" }, D = { en: "Where every number comes from, how we label it, and what DDSEO never claims.", ar: "من أين يأتي كل رقم، وكيف نصنّفه، وما لا يدّعيه DDSEO أبدًا." };
export const generateMetadata = seo("/data-sources", T, D);

export default async function DataSources({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-3xl">
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <h2 className="text-xl font-semibold">{t2({ en: "Providers", ar: "المزوّدون" }, locale)}</h2>
      <div className="card mt-3 overflow-x-auto p-0"><table className="w-full min-w-[26rem] text-start text-sm"><tbody>
        {SOURCES.map((s) => <tr key={s.name} className="border-b border-[var(--border)] last:border-0"><th className="p-3 text-start font-semibold" dir="ltr">{s.name}</th><td className="p-3">{t2(s.used, locale)}</td><td className="p-3 text-[var(--muted)]">{t2(s.cls, locale)}</td></tr>)}
      </tbody></table></div>
      <h2 className="mt-8 text-xl font-semibold">{t2({ en: "Information classes", ar: "فئات المعلومات" }, locale)}</h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">{CLASSES.map((c) => <li key={c.k.en} className="card"><strong>{t2(c.k, locale)}</strong><p className="text-sm text-[var(--muted)]">{t2(c.d, locale)}</p></li>)}</ul>
      <h2 className="mt-8 text-xl font-semibold">{t2({ en: "What DDSEO never claims", ar: "ما لا يدّعيه DDSEO أبدًا" }, locale)}</h2>
      <ul className="mt-3 grid gap-2">{t2(NEVER, locale).map((x) => <li key={x}>• {x}</li>)}</ul>
      <p className="mt-6 text-sm"><Link href={`${lp(locale)}/methodology`} className="underline">{t2({ en: "Read the full methodology", ar: "اقرأ المنهجية كاملة" }, locale)}</Link></p>
    </article>
  );
}
