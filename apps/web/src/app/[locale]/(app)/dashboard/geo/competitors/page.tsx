import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { PageHeader } from "@/components/page-header";
import { Insights } from "../insights";
import { loadGeo } from "../data";
import { CompetitorsForm } from "./competitors-form";

/** AI visibility, Competitors tab: up to five rivals, and the answers that cite them instead of you. */
export default async function GeoCompetitors({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("geoUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const [comps, detail] = await Promise.all([apiGet<{ id: string; domain: string }[]>(`/api/projects/${project}/competitors`, org), loadGeo(org, project)]);
  if (!comps.ok || !detail) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  return (
    <section className="grid gap-6">
      <PageHeader title={t("competitorsTitle")} sub={t("competitorsSub")} />
      <CompetitorsForm org={org} project={project} initial={comps.data} />
      {detail.map(({ c }) => <div key={c.id} className="card grid gap-2"><h2 className="font-medium">{c.name}</h2><Insights org={org} cohort={c.id} locale={locale} only={["gaps"]} open /></div>)}
    </section>
  );
}
