import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { SeverityChip } from "@/components/chips";
import { DoNextCard, ProgressCard, type DoNextItem, type Progress } from "../../../(app)/dashboard/easy-cards";
import { lp } from "@/lib/paths";

import { ClientAuditView, type AuditData } from "@/components/audit-view";

type Shared = {
  audit?: AuditData;
  brand: { name: string; logo: string | null; colour: string } | null;
  isDemo: boolean; project: { name: string; url: string }; lastCrawl: { finishedAt: string | null; pages: number } | null; progress: Progress; doNext: DoNextItem[];
  issues: { severity: string; title: string; affected: number; what: string; why: string; steps: string[]; effort: string }[];
};

export const metadata = { robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" as const };

/** Read-only report behind a share link. No sign-in; the link expires and can be turned off by the owner. */
export default async function SharedReport({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("easy");
  const res = await apiGet<Shared>(`/api/public/shared/${encodeURIComponent(token)}?lang=${locale}`);
  if (!res.ok) return <section className="card mx-auto max-w-xl text-center" data-testid="shared-expired"><p>{t("sharedExpired")}</p><Link href={`${lp(locale)}/sign-up`} className="btn mt-4">{t("sharedCta")}</Link></section>;
  const r = res.data;
  return (
    <section className="grid gap-6" data-testid="shared-report">
      {r.brand && <div className="flex items-center gap-3 border-b-4 pb-3" style={{ borderColor: r.brand.colour }} data-testid="shared-brand">{r.brand.logo && <img src={r.brand.logo} alt="" className="max-h-12 max-w-[10rem]" />}<span className="text-lg font-semibold">{r.brand.name}</span></div>}
      <div>
        <h1 className="text-2xl font-semibold">{t("sharedTitle", { name: r.project.name })}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{t("sharedReadonly")}{r.lastCrawl?.finishedAt ? ` · ${new Date(r.lastCrawl.finishedAt).toLocaleDateString(locale)}` : ""}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2"><DoNextCard locale={locale} items={r.doNext} hasCrawl={!!r.lastCrawl} /><ProgressCard locale={locale} progress={r.progress} /></div>
      {r.audit && <ClientAuditView locale={locale} audit={r.audit} print={false} />}
      <div className="card">
        <h2 className="mb-3 font-medium">{t("sharedIssues")}</h2>
        {r.issues.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("noIssues")}</p> : (
          <ul className="grid gap-4">{r.issues.map((i) => (
            <li key={i.title + i.severity} className="border-b border-[var(--border)] pb-3 last:border-0">
              <div className="flex flex-wrap items-center gap-2"><SeverityChip severity={i.severity} /><b>{i.title}</b><span className="text-xs text-[var(--muted)]">{t("pagesN", { n: i.affected })}</span></div>
              <p className="mt-1 text-sm">{i.what}</p>
              <ol className="mt-1 list-decimal ps-5 text-sm">{i.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            </li>))}</ul>
        )}
      </div>
      {!r.brand && <Link href={`${lp(locale)}/sign-up`} className="btn w-fit">{t("sharedCta")}</Link>}
    </section>
  );
}
