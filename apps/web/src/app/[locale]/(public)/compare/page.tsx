import { seo } from "@/lib/seo";
import Link from "next/link";
import { COMPARE, t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

export const generateMetadata = seo("/compare", { en: "How to compare SEO and AI-visibility tools", ar: "كيف تقارن أدوات السيو وأدوات الظهور في الذكاء الاصطناعي" }, { en: "Ten questions to ask any SEO or AI-visibility tool.", ar: "عشرة أسئلة تطرحها على أي أداة سيو أو ظهور في الذكاء الاصطناعي." });

export default async function Compare({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-3xl">
      <p role="note" className="mb-4 rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{t2(COMPARE.draft, locale)}</p>
      <h1 className="text-3xl font-semibold">{t2(COMPARE.title, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2(COMPARE.intro, locale)}</p>
      <ol className="mt-6 grid gap-4">
        {COMPARE.rows.map((r, i) => (
          <li key={i} className="card"><h2 className="font-medium">{i + 1}. {t2(r.q, locale)}</h2><p className="mt-1 text-sm">{t2(r.a, locale)}</p></li>
        ))}
      </ol>
      <p className="mt-6"><Link className="btn" href={`${lp(locale)}/sign-up`}>{locale === "ar" ? "ابدأ مجانًا (بلا بطاقة)" : "Start free (no card)"}</Link></p>
    </article>
  );
}
