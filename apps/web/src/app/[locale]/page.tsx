import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { SampleBadge } from "@/components/sample-badge";
import { SeverityChip, StatusChip } from "@/components/chips";
import { CrawlButton } from "./crawl-button";

type Overview = {
  project: { name: string; root_url: string };
  isDemo: boolean;
  lastCrawl: { pages_crawled: number; finished_at: string | null } | null;
  latestRun: { id: string; status: string } | null;
  findings: { bySeverity: Record<string, number> };
  aiReadiness: { ruleId: string; status: "pass" | "fail" | "unknown"; affected: number }[];
  blockers: { id: string; rule_id: string; severity: string; template_key: string; affected_count: number; title: string | null }[];
};
type Action = { id: string; title: string; priority_score: number; technical_status: string };

export default async function Overview({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("overview");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{t("body")}</p>;
  const [res, acts] = await Promise.all([apiGet<Overview>(`/api/projects/${project}/overview`, org), apiGet<Action[]>(`/api/projects/${project}/actions`, org)]);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;
  const o = res.data;
  const L = (p: string) => `/${locale}${p}`;
  const sev = ["critical", "high", "medium"] as const;
  const open = Object.values(o.findings.bySeverity).reduce((a, b) => a + b, 0);
  const top = (acts.ok ? acts.data : []).filter((a) => !["verified"].includes(a.technical_status)).slice(0, 10);
  const when = o.lastCrawl?.finished_at ? new Date(o.lastCrawl.finished_at).toLocaleString(locale) : t("never");

  return (
    <section className="grid gap-6">
      <div className="card flex flex-wrap items-start justify-between gap-4">
        <div>
          {o.isDemo && <SampleBadge />}
          <h1 className="text-2xl font-semibold">{o.project.name}</h1>
          <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-[var(--muted)]">{t("domain")}</dt><dd className="break-all">{o.project.root_url}</dd>
            <dt className="text-[var(--muted)]">{t("lastCrawlAt")}</dt><dd>{when}{o.lastCrawl ? ` · ${o.lastCrawl.pages_crawled} ${t("pagesCrawled")}` : ""}</dd>
            <dt className="text-[var(--muted)]">{t("status")}</dt><dd>{o.latestRun?.status ?? "—"}</dd>
          </dl>
        </div>
        <CrawlButton org={org} project={project} activeRun={o.latestRun?.id} activeStatus={o.latestRun?.status} />
      </div>

      <div>
        <h2 className="mb-2 font-medium">{t("bySeverity")}</h2>
        {open === 0 ? <p className="text-[var(--muted)]">{t("noFindings")}</p> : (
          <div className="grid gap-3 sm:grid-cols-3">
            {sev.map((s) => (
              <Link key={s} href={L(`/site-health?severity=${s}`)} className="card block hover:border-[var(--accent)]">
                <SeverityChip severity={s} />
                <div className="mt-2 text-3xl font-semibold">{(o.findings.bySeverity[s] ?? 0).toLocaleString(locale)}</div>
                <div className="text-xs text-[var(--muted)]">{t(s)}</div>
              </Link>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t("sampleNote")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-medium">{t("topActions")}</h2>
          {top.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("noActions")}</p> : (
            <ol className="grid gap-1 text-sm">
              {top.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 border-b border-[var(--border)] py-1.5"><span>{a.title}</span><span className="text-[var(--muted)]">{a.priority_score}</span></li>
              ))}
            </ol>
          )}
          <Link href={L("/actions")} className="mt-2 inline-block text-sm text-[var(--accent)]">{t("viewAll")}</Link>
        </div>
        <div className="card">
          <h2 className="mb-2 font-medium">{t("aiChecks")}</h2>
          <ul className="grid gap-1 text-sm">
            {o.aiReadiness.map((c) => (
              <li key={c.ruleId} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-1.5">
                <span>{c.ruleId}{c.affected ? ` (${c.affected})` : ""}</span>
                <StatusChip kind={c.status} label={t(c.status)} />
              </li>
            ))}
          </ul>
          {o.aiReadiness.every((c) => c.status === "unknown") && <p className="mt-2 text-xs text-[var(--muted)]">{t("runFirst")}</p>}
        </div>
      </div>

      <div className="card">
        <h2 className="mb-2 font-medium">{t("blockers")}</h2>
        {o.blockers.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("noBlockers")}</p> : (
          <ul className="grid gap-1 text-sm">
            {o.blockers.map((b) => (
              <li key={b.id} className="flex items-center gap-3 border-b border-[var(--border)] py-1.5">
                <SeverityChip severity={b.severity} />
                <Link href={L(`/findings/${b.id}`)} className="text-[var(--accent)]">{b.title ?? b.rule_id}</Link>
                <span className="text-[var(--muted)]">{b.template_key} · {b.affected_count}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
