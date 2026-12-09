import { getTranslations, setRequestLocale } from "next-intl/server";

export default async function Reports({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("reportsUi");
  return (
    <section className="card max-w-2xl">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-[var(--muted)]">{t("body")}</p>
      <p className="mt-4 inline-block rounded-full bg-slate-100 px-3 py-1 text-sm">{t("arrives")}</p>
    </section>
  );
}
