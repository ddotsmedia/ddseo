import { getTranslations, setRequestLocale } from "next-intl/server";
import { getOrgs, resolveCtx } from "@/lib/api";
import { PromptTools } from "@/components/visibility";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { AddCohort, CollectButton, CorrectButton } from "../geo-forms";
import { loadGeo } from "../data";
import { lp } from "@/lib/paths";

/** AI visibility, Prompts tab: the questions you track, and the answers collected for them. */
export default async function GeoPrompts({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("geoUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const [detail, orgs] = await Promise.all([loadGeo(org, project, true), getOrgs()]);
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  if (!detail) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  return (
    <section className="grid gap-6">
      <PageHeader title={t("promptsTitle")} sub={t("promptsSub")} />
      <p className="text-sm"><Link href={`${lp(locale)}/dashboard/prompt-research`} className="text-[var(--accent)] underline">{t("researchLink")}</Link></p>
      {detail.map(({ c, a }) => (
        <div key={c.id} className="card grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-medium">{c.name} <span className="text-xs text-[var(--muted)]">v{c.version} · {c.region} · {c.lang} · {c.prompts} {t("promptsCount")}</span></h2><div className="text-xs text-[var(--muted)]">{t("aliasesLabel")}: {c.aliases.join(", ")}</div></div>
            <CollectButton org={org} cohort={c.id} />
          </div>
          {a?.ok && a.data.filter((x) => x.status === "ok").length > 0 ? (
            <details open><summary className="cursor-pointer text-sm text-[var(--accent)]">{t("answers")}</summary>
              <ul className="mt-2 grid gap-2 text-sm">{a.data.filter((x) => x.status === "ok").slice(0, 20).map((x) => {
                const men = (x.corrected ?? x.extraction)?.mentionsBrand ?? false;
                return <li key={x.id} className="border-b border-[var(--border)] pb-2"><div className="font-medium">{x.prompt} <span className="text-xs text-[var(--muted)]">{x.surface} · {x.method}{x.corrected ? ` · ${t("corrected")}` : ""}</span></div><p className="line-clamp-3 text-[var(--muted)]">{x.answer_text}</p><CorrectButton org={org} answer={x.id} mentions={men} /></li>;
              })}</ul></details>
          ) : <p className="text-sm text-[var(--muted)]">{t("noAnswers")}</p>}
          <PromptTools org={org} cohort={c.id} topic={c.topic} schedule={c.schedule} canWrite={canWrite} locale={locale} />
        </div>
      ))}
      <AddCohort org={org} project={project} />
    </section>
  );
}
