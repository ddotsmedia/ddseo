import { seo } from "@/lib/seo";
import Link from "next/link";
import { OLD_NEW, PUBLIC_MODULES, t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

export const generateMetadata = seo("/old-vs-new-seo", { en: "Old SEO vs new SEO", ar: "السيو القديم والسيو الجديد" }, { en: "From ranking on a results page to being the answer: four steps.", ar: "من الترتيب في صفحة النتائج إلى أن تكون الإجابة: أربع خطوات." });

export default async function OldVsNew({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const mod = (slug: string) => PUBLIC_MODULES.find((m) => m.slug === slug);
  return (
    <article className="max-w-3xl">
      <p role="note" className="mb-4 rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{t2(OLD_NEW.draft, locale)}</p>
      <h1 className="text-3xl font-semibold">{t2(OLD_NEW.title, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2(OLD_NEW.intro, locale)}</p>
      <ol className="mt-6 grid gap-4">
        {OLD_NEW.steps.map((s) => (
          <li key={s.k.en} className="card">
            <h2 className="font-medium">{t2(s.k, locale)}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t2(s.old, locale)}</p>
            <p className="mt-1 text-sm">{t2(s.now, locale)}</p>
            <p className="mt-2 flex flex-wrap gap-2 text-sm">{s.modules.map((m) => mod(m)).filter(Boolean).map((m) => <Link key={m!.slug} className="underline" href={`${lp(locale)}/product/${m!.slug}`}>{t2(m!.title, locale)}</Link>)}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6"><Link className="btn" href={`${lp(locale)}/sign-up`}>{locale === "ar" ? "ابدأ مجانًا (بلا بطاقة)" : "Start free (no card)"}</Link></p>
    </article>
  );
}
