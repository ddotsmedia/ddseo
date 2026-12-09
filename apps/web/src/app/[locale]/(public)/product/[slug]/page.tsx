import Link from "next/link";
import { notFound } from "next/navigation";
import { PUBLIC_MODULES, t2 } from "@/lib/public-content";

export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const m = PUBLIC_MODULES.find((x) => x.slug === slug);
  if (!m) notFound();
  return (
    <article className="max-w-2xl">
      <p className="text-sm text-[var(--muted)]"><Link href={`/${locale}/welcome`} className="hover:underline">DDSEO</Link> / {t2({ en: "Modules", ar: "الوحدات" }, locale)}</p>
      <h1 className="mt-2 text-3xl font-semibold">{t2(m.title, locale)}</h1>
      <p className="mt-3 text-[var(--muted)]">{t2(m.tagline, locale)}</p>
      <ul className="mt-5 grid gap-2">{t2(m.points, locale).map((p) => <li key={p}>• {p}</li>)}</ul>
      <p className="mt-5 text-sm">{m.status === "available" ? t2({ en: "Available now.", ar: "متاحة الآن." }, locale) : t2({ en: "Coming soon — not available yet.", ar: "قريبًا — غير متاحة بعد." }, locale)}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={`/${locale}/free-audit`} className="btn">{t2({ en: "Run a free audit", ar: "افحص موقعك مجانًا" }, locale)}</Link>
        <Link href={`/${locale}/request-licence`} className="btn btn-ghost">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجانيًا" }, locale)}</Link>
      </div>
    </article>
  );
}
