import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SeverityChip } from "@/components/chips";
import { InfoTip } from "@/components/info-tip";
import { lp } from "@/lib/paths";

export type DoNextItem = { findingId: string; ruleId: string; severity: string; affected: number; title: string; headline: string; effort: string; effortLabel: string };
export type Progress = { percent: number | null; open: number | null; resolved: number | null; trend: number[]; since: string | null };

/** "Do this next": the three most valuable fixes with the time each takes. */
export async function DoNextCard({ locale, items, hasCrawl }: { locale: string; items: DoNextItem[]; hasCrawl: boolean }) {
  const t = await getTranslations("easy");
  return (
    <div className="card" data-testid="do-next">
      <h2 className="mb-3 font-medium">{t("doNextTitle")}<InfoTip text={t("tipDoNext")} label={t("helpMetric")} /></h2>
      {items.length === 0 ? <p className="text-sm text-[var(--muted)]">{hasCrawl ? t("doNextEmpty") : t("doNextNoCrawl")}</p> : (
        <ol className="grid gap-3">
          {items.map((i, n) => (
            <li key={i.findingId} className="grid gap-1 border-b border-[var(--border)] pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{n + 1}.</span><SeverityChip severity={i.severity} /><span className="chip chip-neutral">{i.effortLabel}</span><span className="text-xs text-[var(--muted)]">{t("pagesN", { n: i.affected })}</span></div>
              <p className="text-sm">{i.headline}</p>
              <Link href={`${lp(locale)}/dashboard/findings/${i.findingId}`} className="btn w-fit text-sm" data-testid="fix-this">{t("fixThis")}</Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Share of critical and high issues fixed, with a small trend line. Unknown (no critical/high history) is shown as such, never 0 or 100. */
export async function ProgressCard({ locale, progress }: { locale: string; progress: Progress }) {
  const t = await getTranslations("easy");
  const total = (progress.open ?? 0) + (progress.resolved ?? 0);
  const pts = progress.trend.length > 1 ? progress.trend : [];
  const W = 160, H = 40;
  const poly = pts.map((v, i) => `${Math.round((i / (pts.length - 1)) * W)},${Math.round(H - 4 - (v / 100) * (H - 8))}`).join(" ");
  return (
    <div className="card" data-testid="progress-card">
      <h2 className="mb-3 font-medium">{t("progressTitle")}<InfoTip text={t("tipProgress")} label={t("helpMetric")} /></h2>
      {progress.percent === null ? <p className="text-sm text-[var(--muted)]">{t("progressNone")}</p> : (
        <>
          <div className="flex items-end justify-between gap-4">
            <div className="text-4xl font-semibold">{progress.percent.toLocaleString(locale)}%</div>
            {poly && <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={t("progressTrend")} style={{ direction: "ltr" }}><polyline points={poly} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>}
          </div>
          <div className="progress-bar mt-3" role="progressbar" aria-label={t("progressTitle")} aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress.percent}%` }} /></div>
          <p className="mt-2 text-sm text-[var(--muted)]">{t("progressBody", { resolved: (progress.resolved ?? 0).toLocaleString(locale), total: total.toLocaleString(locale) })}</p>
          {progress.since && <p className="text-xs text-[var(--muted)]">{t("progressSince", { date: new Date(progress.since).toLocaleDateString(locale) })}</p>}
        </>
      )}
    </div>
  );
}
