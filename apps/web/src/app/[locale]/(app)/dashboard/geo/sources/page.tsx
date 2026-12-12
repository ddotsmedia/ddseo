import { getTranslations, setRequestLocale } from "next-intl/server";
import { resolveCtx } from "@/lib/api";
import { PageHeader } from "@/components/page-header";
import { Insights } from "../insights";
import { loadGeo } from "../data";

/** AI visibility, Sources tab: which sites AI answers cite, and where competitors are cited instead of you. */
export default async function GeoSources({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("geoUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const detail = await loadGeo(org, project);
  if (!detail) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  return (
    <section className="grid gap-6">
      <PageHeader title={t("sourcesTitle")} sub={t("sourcesSub")} />
      {detail.length === 0 && <p className="card text-[var(--muted)]">{t("empty")}</p>}
      {detail.map(({ c }) => <div key={c.id} className="card grid gap-2"><h2 className="font-medium">{c.name}</h2><Insights org={org} cohort={c.id} locale={locale} only={["sources", "gaps"]} open /></div>)}
    </section>
  );
}
