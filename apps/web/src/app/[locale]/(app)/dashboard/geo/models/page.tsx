import { getTranslations, setRequestLocale } from "next-intl/server";
import { resolveCtx } from "@/lib/api";
import { PageHeader } from "@/components/page-header";
import { frac, loadGeo, pct } from "../data";

/** AI visibility, Models tab: each assistant and how it was collected (interface vs model API are never merged). */
export default async function GeoModels({ params }: { params: Promise<{ locale: string }> }) {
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
      <PageHeader title={t("modelsTitle")} sub={t("modelsSub")} />
      {detail.length === 0 && <p className="card text-[var(--muted)]">{t("empty")}</p>}
      {detail.map(({ c, m }) => (
        <div key={c.id} className="card grid gap-2"><h2 className="font-medium">{c.name}</h2>
          {m.ok && m.data.series.length > 0 ? <div className="overflow-x-auto"><table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1.5 text-start">{t("surface")}</th><th className="py-1.5 text-start">{t("method")}</th><th className="py-1.5 text-start">{t("mention")}</th><th className="py-1.5 text-start">{t("citation")}</th><th className="py-1.5 text-start">{t("coverage")}</th></tr></thead>
            <tbody>{m.data.series.map((s) => <tr key={`${s.method}${s.surface}`} className="border-b border-[var(--border)]"><td className="py-1.5">{s.surface}</td><td className="py-1.5">{t(s.method === "ai_interface" ? "interface" : "modelApi")}</td><td className="py-1.5">{pct(s.mentionRate)}</td><td className="py-1.5">{pct(s.citationRate)}</td>
              <td className="py-1.5">{frac(s.coverage)}{Object.keys(s.coverage.failures).length ? <span className="text-[var(--muted)]"> · {Object.entries(s.coverage.failures).map(([k, v]) => `${k} ${v}`).join(", ")}</span> : null}</td></tr>)}</tbody></table></div>
            : <p className="text-sm text-[var(--muted)]">{t("noAnswers")}</p>}
        </div>
      ))}
    </section>
  );
}
