import { getTranslations, setRequestLocale } from "next-intl/server";
import { MT } from "@/components/metric-tip";
import { resolveCtx } from "@/lib/api";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { CollectButton } from "./geo-forms";
import { frac, loadGeo, pct } from "./data";
import { lp } from "@/lib/paths";

/** AI visibility, Overview tab: how often AI answers mention and cite you, per assistant. */
export default async function Geo({ params }: { params: Promise<{ locale: string }> }) {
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
      <PageHeader title={t("title")} sub={t("intro")} />
      <p className="text-sm"><Link href={`${lp(locale)}/dashboard/brand`} className="text-[var(--accent)] underline">{t("brandLink")}</Link></p>
      {detail.length === 0 && <div className="card grid max-w-xl gap-2" data-testid="geo-empty"><p className="text-[var(--muted)]">{t("empty")}</p><Link href={`${lp(locale)}/dashboard/geo/prompts`} className="btn w-fit">{t("addPrompts")}</Link></div>}
      {detail.map(({ c, m }) => (
        <div key={c.id} className="card grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-medium">{c.name} <span className="text-xs text-[var(--muted)]">v{c.version} · {c.region} · {c.lang} · {c.prompts} {t("promptsCount")}</span></h2></div>
            <CollectButton org={org} cohort={c.id} />
          </div>
          {m.ok && m.data.series.length > 0 ? (
            <div className="overflow-x-auto"><table className="w-full text-start text-sm">
              <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1.5 text-start">{t("surface")}</th><th className="py-1.5 text-start">{t("mention")}<MT k="ai_mention" l={locale} /></th><th className="py-1.5 text-start">{t("citation")}<MT k="ai_citation" l={locale} /></th></tr></thead>
              <tbody>{m.data.series.map((s) => (
                <tr key={`${s.method}${s.surface}`} className="border-b border-[var(--border)]"><td className="py-1.5">{s.surface}</td>
                  <td className="py-1.5">{pct(s.mentionRate)} <span className="text-[var(--muted)]">({frac(s.mentionRate)})</span></td>
                  <td className="py-1.5">{pct(s.citationRate)} <span className="text-[var(--muted)]">({frac(s.citationRate)})</span></td></tr>
              ))}</tbody>
            </table><p className="mt-1 text-xs text-[var(--muted)]">{t("separate")}</p></div>
          ) : <p className="text-sm text-[var(--muted)]">{t("noAnswers")}</p>}
        </div>
      ))}
    </section>
  );
}
