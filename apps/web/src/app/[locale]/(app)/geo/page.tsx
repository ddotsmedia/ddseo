import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import Link from "next/link";
import { Insights } from "./insights";
import { AddCohort, CollectButton, CorrectButton } from "./geo-forms";

type Cohort = { id: string; name: string; version: number; lang: string; region: string; prompts: number; aliases: string[]; last_collected: string | null };
type Rate = { numerator: number; denominator: number; rate: number | null };
type Series = { method: string; surface: string; mentionRate: Rate; citationRate: Rate; coverage: Rate & { failures: Record<string, number> }; mentionCounts: Record<string, number> };
type Answer = { id: string; prompt: string; surface: string; method: string; status: string; answer_text: string | null; extraction: { mentionsBrand: boolean } | null; corrected: { mentionsBrand: boolean } | null };

const pct = (r: Rate) => (r.rate === null ? "—" : `${(r.rate * 100).toFixed(0)}%`);
const frac = (r: Rate) => `${r.numerator}/${r.denominator}`;

export default async function Geo({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("geoUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const cs = await apiGet<Cohort[]>(`/api/projects/${project}/cohorts`, org);
  if (!cs.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;
  const latest = cs.data.filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i);
  const detail = await Promise.all(latest.map(async (c) => ({
    c,
    m: await apiGet<{ series: Series[] }>(`/api/cohorts/${c.id}/metrics`, org),
    a: await apiGet<Answer[]>(`/api/cohorts/${c.id}/answers`, org),
  })));

  return (
    <section className="grid gap-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-[var(--muted)]">{t("intro")}</p>
      <p className="text-sm"><Link href={`/${locale}/brand`} className="text-[var(--accent)] underline">{locale === "ar" ? "حقائق العلامة وJSON-LD وأفكار الأسئلة" : "Brand facts, JSON-LD and prompt ideas"}</Link></p>
      {detail.length === 0 && <p className="card text-[var(--muted)]">{t("empty")}</p>}
      {detail.map(({ c, m, a }) => (
        <div key={c.id} className="card grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-medium">{c.name} <span className="text-xs text-[var(--muted)]">v{c.version} · {c.region} · {c.lang} · {c.prompts} {t("promptsCount")}</span></h2><div className="text-xs text-[var(--muted)]">{t("aliasesLabel")}: {c.aliases.join(", ")}</div></div>
            <CollectButton org={org} cohort={c.id} />
          </div>
          {m.ok && m.data.series.length > 0 ? (
            <div className="overflow-x-auto"><table className="w-full text-start text-sm">
              <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1.5 text-start">{t("surface")}</th><th className="py-1.5 text-start">{t("method")}</th><th className="py-1.5 text-start">{t("mention")}</th><th className="py-1.5 text-start">{t("citation")}</th><th className="py-1.5 text-start">{t("coverage")}</th></tr></thead>
              <tbody>{m.data.series.map((s) => (
                <tr key={`${s.method}${s.surface}`} className="border-b border-[var(--border)]">
                  <td className="py-1.5">{s.surface}</td><td className="py-1.5">{t(s.method === "ai_interface" ? "interface" : "modelApi")}</td>
                  <td className="py-1.5">{pct(s.mentionRate)} <span className="text-[var(--muted)]">({frac(s.mentionRate)})</span></td>
                  <td className="py-1.5">{pct(s.citationRate)} <span className="text-[var(--muted)]">({frac(s.citationRate)})</span></td>
                  <td className="py-1.5">{frac(s.coverage)}{Object.keys(s.coverage.failures).length ? <span className="text-[var(--muted)]"> · {Object.entries(s.coverage.failures).map(([k, v]) => `${k} ${v}`).join(", ")}</span> : null}</td>
                </tr>
              ))}</tbody>
            </table><p className="mt-1 text-xs text-[var(--muted)]">{t("separate")}</p></div>
          ) : <p className="text-sm text-[var(--muted)]">{t("noAnswers")}</p>}
          <Insights org={org} cohort={c.id} locale={locale} />
          {a.ok && a.data.filter((x) => x.status === "ok").length > 0 && (
            <details><summary className="cursor-pointer text-sm text-[var(--accent)]">{t("answers")}</summary>
              <ul className="mt-2 grid gap-2 text-sm">{a.data.filter((x) => x.status === "ok").slice(0, 20).map((x) => {
                const men = (x.corrected ?? x.extraction)?.mentionsBrand ?? false;
                return <li key={x.id} className="border-b border-[var(--border)] pb-2"><div className="font-medium">{x.prompt} <span className="text-xs text-[var(--muted)]">{x.surface} · {x.method}{x.corrected ? ` · ${t("corrected")}` : ""}</span></div><p className="line-clamp-3 text-[var(--muted)]">{x.answer_text}</p><CorrectButton org={org} answer={x.id} mentions={men} /></li>;
              })}</ul></details>
          )}
        </div>
      ))}
      <AddCohort org={org} project={project} />
    </section>
  );
}
