import { getTranslations, setRequestLocale } from "next-intl/server";
import { MT } from "@/components/metric-tip";
import { apiGet, resolveCtx } from "@/lib/api";
import { EmptyNext } from "@/components/empty-next";
import { appPath } from "@/lib/paths";
import { PageSub } from "@/components/page-sub";
import { PrintButton } from "@/components/print-button";
import { lp } from "@/lib/paths";

type Run = { id: string; status: string; pages_crawled: number; finished_at: string | null; has_report: boolean; has_pdf: boolean };

export default async function Reports({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("reportsUi");
  const ct = await getTranslations("common");
  const en = await getTranslations("emptyNext");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Run[]>(`/api/projects/${project}/crawl-runs`, org);
  const runs = res.ok ? res.data.filter((r) => r.has_report) : [];
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="reports" /><div className="no-print"><PrintButton label={en("printPdf")} /></div>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("body")}</p>
      <p className="mt-2"><a className="text-sm text-[var(--accent)]" href={`${lp(locale)}/dashboard/reports/monthly`}>{locale === "ar" ? "التقرير الشهري (خمسة محاور)" : "Monthly five-pillar report"}</a></p>
      {runs.length === 0 ? <EmptyNext title={en("reportsTitle")} body={en("reportsBody")} cta={en("reportsCta")} href={appPath(locale, "/reports/monthly")} /> : (
        <ul className="mt-4 grid gap-2">
          {runs.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center justify-between gap-3">
              <span>{r.finished_at ? new Date(r.finished_at).toLocaleString(locale) : "—"} · {r.pages_crawled} {t("pages")}<MT k="pages_crawled" l={locale} /></span>
              <span className="flex gap-2">
                <a className="btn btn-ghost" href={`${lp(locale)}/dashboard/reports/download?run=${r.id}&fmt=html`} target="_blank" rel="noreferrer">HTML</a>
                {r.has_pdf && <a className="btn" href={`${lp(locale)}/dashboard/reports/download?run=${r.id}&fmt=pdf`} target="_blank" rel="noreferrer">PDF</a>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
