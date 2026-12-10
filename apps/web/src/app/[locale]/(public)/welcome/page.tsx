import Link from "next/link";
import { HOME, PUBLIC_MODULES, t2 } from "@/lib/public-content";

export default async function Welcome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="grid gap-12">
      <section className="hero">
        <h1 className="max-w-3xl text-3xl leading-tight md:text-5xl">{t2(HOME.title, locale)}</h1>
        <p className="mt-4 max-w-2xl text-[var(--on-dark)]">{t2(HOME.sub, locale)}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/${locale}/free-audit`} className="btn btn-on-dark">{t2(HOME.ctaAudit, locale)}</Link>
          <Link href={`/${locale}/free-ai-check`} className="btn btn-ghost" style={{ color: "#fff", borderColor: "rgba(255,255,255,.3)" }}>{t2(HOME.ctaAi, locale)}</Link>
          <Link href={`/${locale}/sign-up`} className="btn btn-ghost" style={{ color: "#fff", borderColor: "rgba(255,255,255,.3)" }} data-testid="cta-start-free">{t2(HOME.ctaLic, locale)}</Link>
        </div>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t2({ en: "Ten modules", ar: "عشر وحدات" }, locale)}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {PUBLIC_MODULES.map((m) => (
            <li key={m.slug} className="card p-4">
              <Link href={`/${locale}/product/${m.slug}`} className="font-medium hover:underline">{t2(m.title, locale)}</Link>
              <p className="mt-1 text-sm text-[var(--muted)]">{t2(m.tagline, locale)}</p>
              {m.status === "soon" && <p className="mt-2 text-xs text-[var(--muted)]">{t2({ en: "Coming soon", ar: "قريبًا" }, locale)}</p>}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t2({ en: "How we treat data", ar: "كيف نتعامل مع البيانات" }, locale)}</h2>
        <ul className="mt-3 grid gap-2 text-sm">{t2(HOME.principles, locale).map((p) => <li key={p}>• {p}</li>)}</ul>
        <p className="mt-3 text-sm"><Link href={`/${locale}/methodology`} className="underline">{t2({ en: "Read the methodology", ar: "اقرأ المنهجية" }, locale)}</Link></p>
      </section>
    </div>
  );
}
