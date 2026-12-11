import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PUBLIC_MODULES, t2 } from "@/lib/public-content";
import { MODULE_DETAIL } from "@/lib/site-content";
import { pageMeta } from "@/lib/seo";
import { SampleFrame } from "@/components/site-ui";
import { home, lp } from "@/lib/paths";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params; const m = PUBLIC_MODULES.find((x) => x.slug === slug);
  return m ? pageMeta(locale, `/product/${slug}`, m.title, m.tagline) : {};
}

export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const m = PUBLIC_MODULES.find((x) => x.slug === slug);
  if (!m) notFound();
  const d = MODULE_DETAIL[slug];
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  return (
    <article className="max-w-3xl">
      <p className="text-sm text-[var(--muted)]"><Link href={`${home(locale)}`} className="hover:underline">DDSEO</Link> / {t2({ en: "Modules", ar: "الوحدات" }, locale)}</p>
      <h1 className="mt-2 text-3xl font-semibold">{t2(m.title, locale)}</h1>
      <p className="mt-3 text-[var(--muted)]">{t2(m.tagline, locale)}</p>
      <ul className="mt-5 grid gap-2">{t2(m.points, locale).map((p) => <li key={p}>• {p}</li>)}</ul>
      <p className="mt-5 text-sm" data-testid="module-availability">{m.status === "available" ? t2({ en: "Available now.", ar: "متاحة الآن." }, locale) : t2({ en: "Coming soon — not available yet.", ar: "قريبًا — غير متاحة بعد." }, locale)}{d?.needs ? ` ${L("Needs a connection:", "تحتاج ربطًا:")} ${t2(d.needs, locale)}.` : ""}</p>
      {d && (
        <div className="mt-6 grid gap-4 md:grid-cols-2" data-testid="module-detail">
          <div className="grid content-start gap-3 text-sm">
            <section><h2 className="font-semibold">{L("What it measures", "ما الذي تقيسه")}</h2><p className="mt-1">{t2(d.measures, locale)}</p></section>
            <section><h2 className="font-semibold">{L("Data source", "مصدر البيانات")}</h2><p className="mt-1">{t2(d.source, locale)}</p></section>
            <section><h2 className="font-semibold">{L("Information class", "فئة المعلومة")}</h2><p className="mt-1">{t2(d.infoClass, locale)} · <Link href={`${lp(locale)}/data-sources`} className="underline">{L("what this means", "ماذا يعني هذا")}</Link></p></section>
            <section><h2 className="font-semibold">{L("Sample finding", "مثال على ملاحظة")}</h2><p className="mt-1">{t2(d.sample, locale)}</p></section>
          </div>
          <SampleFrame locale={locale} title={t2(m.title, locale)} rows={d.sampleRows} note={t2(d.sample, locale)} />
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={`${lp(locale)}/free-audit`} className="btn">{t2({ en: "Run a free audit", ar: "افحص موقعك مجانًا" }, locale)}</Link>
        <Link href={`${lp(locale)}/sign-up`} className="btn btn-ghost">{t2({ en: "Start free (no card)", ar: "ابدأ مجانًا (بلا بطاقة)" }, locale)}</Link>
        <Link href={`${lp(locale)}/request-licence`} className="btn btn-ghost">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجاني" }, locale)}</Link>
      </div>
    </article>
  );
}
