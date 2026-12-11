import Link from "next/link";
import { TRUST_TICKS } from "@/lib/prefill";
import type { Metadata } from "next";
import { HOME, PUBLIC_MODULES, t2 } from "@/lib/public-content";
import { HOW, MODULE_DETAIL, WHY } from "@/lib/site-content";
import { SITE, pageMeta } from "@/lib/seo";
import { InstantCheck } from "@/components/instant-check";
import { Explainer, PlanCard } from "@/components/public-sections";
import { SampleBadge } from "@/components/site-ui";
import { JsonLd } from "@/components/json-ld";
import { lp } from "@/lib/paths";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return pageMeta((await params).locale, "/", { en: "See how your website shows up on Google and in AI answers", ar: "اعرف كيف يظهر موقعك في Google وفي إجابات الذكاء الاصطناعي" }, { en: "Free check of your site for SEO, answer engines and AI search. English and Arabic. No card.", ar: "فحص مجاني لموقعك للسيو ومحركات الإجابة وبحث الذكاء الاصطناعي. بالعربية والإنجليزية. بلا بطاقة." });
}

export default async function Welcome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  return (
    <div className="grid gap-12">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [
        { "@type": "Organization", name: "DDSEO", url: SITE },
        { "@type": "SoftwareApplication", name: "DDSEO", applicationCategory: "BusinessApplication", operatingSystem: "Web", url: SITE, inLanguage: ["en", "ar"], description: "SEO, answer-engine and AI-search checks for websites, in English and Arabic.", offers: { "@type": "Offer", price: "0", priceCurrency: "AED", description: "Free plan" } },
      ] }} />
      <section className="hero">
        <div className="grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <h1 className="max-w-3xl text-3xl leading-tight md:text-5xl">{t2(HOME.title, locale)}</h1>
            <p className="mt-4 max-w-2xl text-[var(--on-dark)]">{t2(HOME.sub, locale)}</p>
            <div className="mt-6"><InstantCheck locale={locale} dark /></div>
            <div className="mt-6 flex flex-wrap gap-3 text-sm">
              <Link href={`${lp(locale)}/tour`} className="underline text-[var(--on-dark)]">{t2({ en: "See the 60-second tour", ar: "شاهد الجولة في 60 ثانية" }, locale)}</Link>
              <Link href={`${lp(locale)}/free-audit`} className="underline text-[var(--on-dark)]">{t2(HOME.ctaAudit, locale)}</Link>
              <Link href={`${lp(locale)}/free-ai-check`} className="underline text-[var(--on-dark)]">{t2(HOME.ctaAi, locale)}</Link>
              <Link href={`${lp(locale)}/sign-up`} className="underline text-[var(--on-dark)]" data-testid="cta-start-free">{t2(HOME.ctaLic, locale)}</Link>
              <Link href={`${lp(locale)}/demo`} className="underline text-[var(--on-dark)]" data-testid="cta-demo">{L("Explore the live demo (no sign-up)", "استكشف النسخة التجريبية (بلا تسجيل)")}</Link>
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--on-dark)]" data-testid="trust-ticks">{TRUST_TICKS.map((x) => <li key={x.en}>✓ {t2(x, locale)}</li>)}</ul>
          </div>
          <div className="hidden text-[var(--text)] lg:block" aria-hidden={false}>
            <figure className="card grid gap-2 p-2" data-testid="hero-shot"><div className="flex justify-end px-1 pt-1"><SampleBadge locale={locale} /></div><img src={`/hero/demo-${locale === "ar" ? "ar" : "en"}.webp`} width={960} height={1123} loading="eager" alt={L("DDSEO demo workspace: next fixes, progress and AI assistant answers for a sample clinic website", "مساحة عمل DDSEO التجريبية: الإصلاحات التالية والتقدم وإجابات مساعدي الذكاء لموقع عيادة تجريبي")} className="h-auto w-full rounded-lg" /><figcaption className="px-2 pb-1 text-xs text-[var(--muted)]">{L("Sample data, not a real customer.", "بيانات تجريبية وليست لعميل حقيقي.")}</figcaption></figure>
          </div>
        </div>
      </section>
      <Explainer locale={locale} />
      <section aria-labelledby="how-h" data-testid="how-it-works">
        <h2 id="how-h" className="text-xl font-semibold">{L("How it works", "كيف يعمل")}</h2>
        <ol className="mt-4 grid gap-3 md:grid-cols-4">{HOW.map((h) => <li key={h.t.en} className="card grid content-start gap-1"><h3 className="font-semibold">{t2(h.t, locale)}</h3><p className="text-sm text-[var(--muted)]">{t2(h.d, locale)}</p></li>)}</ol>
      </section>
      <section aria-labelledby="why-h" data-testid="why-ddseo">
        <h2 id="why-h" className="text-xl font-semibold">{L("Why DDSEO", "لماذا DDSEO")}</h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-3">{WHY.map((w) => <li key={w.t.en} className="card grid content-start gap-1"><h3 className="font-semibold">{t2(w.t, locale)}</h3><p className="text-sm text-[var(--muted)]">{t2(w.d, locale)}</p></li>)}</ul>
      </section>
      <PlanCard locale={locale} />
      <section data-testid="module-grid">
        <h2 className="text-xl font-semibold">{L("Ten tools in one place", "عشر أدوات في مكان واحد")}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {PUBLIC_MODULES.map((m) => {
            const d = MODULE_DETAIL[m.slug];
            return (
              <li key={m.slug} className="card">
                <div className="flex flex-wrap items-center gap-2"><Link href={`${lp(locale)}/product/${m.slug}`} className="font-medium hover:underline">{t2(m.title, locale)}</Link>
                  <span className="chip chip-pass" data-testid={`module-status-${m.slug}`}>{L("Live", "متاح")}</span>{d?.needs && <span className="chip chip-needs">{L("Needs connection", "يحتاج ربطًا")}</span>}</div>
                <p className="mt-1 text-sm text-[var(--muted)]">{t2(m.tagline, locale)}</p>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t2({ en: "How we treat data", ar: "كيف نتعامل مع البيانات" }, locale)}</h2>
        <ul className="mt-3 grid gap-2 text-sm">{t2(HOME.principles, locale).map((p) => <li key={p}>• {p}</li>)}</ul>
        <p className="mt-3 text-sm"><Link href={`${lp(locale)}/data-sources`} className="underline">{L("Data sources and methodology", "مصادر البيانات والمنهجية")}</Link></p>
      </section>
      <section className="card flex flex-wrap items-center gap-3 p-5" data-testid="licence-cta">
        <p className="font-medium">{L("Want more than the free plan? Request a free Growth licence key (90 days).", "تريد أكثر من الخطة المجانية؟ اطلب مفتاح Growth مجانيًا (90 يومًا).")}</p>
        <Link href={`${lp(locale)}/request-licence`} className="btn">{L("Request a free licence key", "اطلب مفتاح ترخيص مجاني")}</Link>
      </section>
    </div>
  );
}
