import { getTranslations, setRequestLocale } from "next-intl/server";
import { GUIDE } from "@/lib/guide-content";

export default async function Guide({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("easy");
  const l = locale === "ar" ? "ar" : "en";
  return (
    <section className="max-w-3xl">
      <h1 className="text-2xl font-semibold">{t("guideTitle")}</h1>
      <p className="mt-2 text-[var(--muted)]">{t("guideIntro")}</p>
      <nav aria-label={t("guideTitle")} className="mt-4 flex flex-wrap gap-2">{GUIDE.map((g) => <a key={g.id} href={`#${g.id}`} className="chip chip-neutral">{g.title[l]}</a>)}</nav>
      <div className="mt-6 grid gap-4">
        {GUIDE.map((g) => (
          <article key={g.id} id={g.id} className="card scroll-mt-20">
            <h2 className="font-medium">{g.title[l]}</h2>
            {g.body[l].map((p) => <p key={p} className="mt-2 text-sm leading-relaxed">{p}</p>)}
          </article>
        ))}
      </div>
    </section>
  );
}
