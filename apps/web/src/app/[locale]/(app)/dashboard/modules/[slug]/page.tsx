import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { MODULES } from "@/lib/modules";

export default async function ModulePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const m = MODULES.find((x) => x.slug === slug);
  if (!m) notFound();
  const t = await getTranslations("modules");
  return (
    <section className="card max-w-2xl">
      <h1 className="text-2xl font-semibold">{t(m.key)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t(`${m.key}Desc`)}</p>
      <p className="mt-4 inline-block rounded-full bg-[var(--background)] px-3 py-1 text-sm">{t("arrives", { sprint: m.sprint })}</p>
    </section>
  );
}
