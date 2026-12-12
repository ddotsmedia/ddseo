import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { SampleBadge } from "@/components/sample-badge";
import { SeverityChip, StatusChip } from "@/components/chips";
import { CrawlButton } from "./crawl-button";
import { Suggestions } from "./suggestions";
import { DoNextCard, ProgressCard, type DoNextItem, type Progress } from "./easy-cards";
import { redirect } from "next/navigation";
import { ToolCards } from "@/components/tool-cards";
import { ChecklistWidget, type ChecklistStep } from "@/components/checklist-widget";
import { ShareControl } from "@/components/share-control";
import { ShareDownload } from "@/components/share-download";
import { InfoTip } from "@/components/info-tip";
import { getMode } from "@/lib/mode";
import { WorkflowHome } from "@/components/workflow-home";
import { WhiteLabelButton } from "@/components/p1-misc";
import { lp, appPath } from "@/lib/paths";
import { headers } from "next/headers";
import { isAdminHost, shouldShowOnboarding } from "@/lib/onboarding-gate";

type Q3 = { citedByAi: { citationRate: number | null; answers: number | null }; contentMatchesIntent: { ctaMissingPages: number | null; contactRouteMissingPages: number | null; bofuGaps: number | null }; proofWeShow: { pages: number | null; data: number | null; examples: number | null; authors: number | null } };

type Overview = {
  crawlable: boolean;
  analytics: { aiSources: { source: string; sessions: number; keyEvents: number; conversionRate: number | null }[] } | null;
  aiBots: { bot: string; access: "allowed" | "blocked" | "unknown" }[];
  project: { name: string; root_url: string };
  isDemo: boolean;
  lastCrawl: { pages_crawled: number; finished_at: string | null } | null;
  latestRun: { id: string; status: string; failure_reason?: string | null } | null;
  crawlInProgress: boolean;
  findings: { bySeverity: Record<string, number>; rulesBySeverity: Record<string, number> };
  aiReadiness: { ruleId: string; status: "pass" | "fail" | "unknown" | "not_applicable"; affected: number }[];
  blockers: { id: string; rule_id: string; severity: string; template_key: string; affected_count: number; title: string | null }[];
};
type Action = { id: string; title: string; priority_score: number; technical_status: string; severity: string | null; affected_count: number | null };

export default async function Overview({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("overview");
  const at = await getTranslations("ai");
  const { org, project } = await resolveCtx();
  const mode = await getMode();
  const expert = mode === "expert";
  const et = await getTranslations("easy");
  let ownerWs = false;
  if (org && !project) {
    // Owner workspace, admin host and zero projects never go to the wizard (lib/onboarding-gate.ts). Unknown owner status counts as owner: no redirect.
    const plan = await apiGet<{ ownerWorkspace?: boolean }>("/api/plan", org);
    ownerWs = !plan.ok || plan.data.ownerWorkspace === true;
    const h = (await headers()).get("x-forwarded-host") ?? (await headers()).get("host");
    if (isAdminHost(h, process.env.ADMIN_HOST)) redirect(`${lp(locale)}/admin`);
    if (shouldShowOnboarding({ ownerWorkspace: ownerWs, projects: 0 }, h, process.env.ADMIN_HOST)) redirect(`${lp(locale)}/dashboard/onboarding`);   // three short questions replace the empty start screen
  }
  if (!org || !project) return (
    <section className="card max-w-xl text-center" data-testid="no-project">
      <h1 className="text-2xl">{t("title")}</h1>
      <p className="mt-2 text-[var(--muted)]">{t("body")}</p>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("createHint")}</p>
      <Link href={`${lp(locale)}/dashboard/projects`} className="btn mt-4">{t(ownerWs ? "addFirstProject" : "createFirst")}</Link>
    </section>
  );
  const ot = await getTranslations("checklist");
  // All calls start together, so one slow or failing call can never fail the others (the per-render breaker only affects calls started after it trips).
  const [res, q3res, easy, cl, acts, sugg] = await Promise.all([
    apiGet<Overview>(`/api/projects/${project}/overview`, org),
    expert ? apiGet<Q3>(`/api/projects/${project}/three-questions`, org) : Promise.resolve(null),
    apiGet<{ hasCrawl: boolean; doNext: DoNextItem[]; progress: Progress }>(`/api/projects/${project}/easy?lang=${locale}`, org),
    apiGet<{ steps: ChecklistStep[] }>(`/api/projects/${project}/onboarding-checklist`, org),
    apiGet<Action[]>(`/api/projects/${project}/actions`, org),
    apiGet<{ findingId: string; title: string; severity: string; affected: number }[]>(`/api/projects/${project}/action-suggestions`, org),
  ]);
  const L = (p: string) => appPath(locale, p);
  if (!res.ok) return (
    // Degraded: the project summary failed, but every other section that loaded is still shown.
    <section className="grid gap-6" data-testid="overview-degraded">
      <p role="alert" className="card text-sm text-[var(--danger)]">{t("summaryUnavailable")}</p>
      <ToolCards org={org} project={project} locale={locale} />
      {easy.ok && (
        <div className="grid gap-6 lg:grid-cols-2">
          <DoNextCard locale={locale} items={easy.data.doNext} hasCrawl={easy.data.hasCrawl} />
          <ProgressCard locale={locale} progress={easy.data.progress} />
        </div>
      )}
    </section>
  );
  const o = res.data;
  const sev = ["critical", "high", "medium"] as const;
  const ar = locale === "ar";
  const open = Object.values(o.findings.rulesBySeverity).reduce((a, b) => a + b, 0);
  const top = (acts.ok ? acts.data : []).filter((a) => !["verified", "done"].includes(a.technical_status)).slice(0, 10);
  const when = o.lastCrawl?.finished_at ? new Date(o.lastCrawl.finished_at).toLocaleString(locale) : t("never");

  return (
    <section className="grid gap-6" data-testid="overview-data">
      <div className="card flex flex-wrap items-start justify-between gap-4">
        <div>
          {o.isDemo && <SampleBadge />}
          <h1 className="text-2xl font-semibold">{o.project.name}</h1>
          <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-[var(--muted)]">{t("domain")}</dt><dd className="break-all">{o.project.root_url}</dd>
            <dt className="text-[var(--muted)]">{t("lastCrawlAt")}</dt><dd>{when}{o.lastCrawl ? ` · ${o.lastCrawl.pages_crawled} ${t("pagesCrawled")}` : ""}</dd>
            {expert && <><dt className="text-[var(--muted)]">{t("status")}</dt><dd>{o.latestRun?.status ?? "—"}</dd></>}
          </dl>
          {o.crawlInProgress && o.lastCrawl && <p role="status" className="mt-2 text-sm text-[var(--muted)]">{ar ? "زحف جديد قيد التنفيذ. الأرقام أدناه من آخر زحف مكتمل." : "New crawl in progress. The numbers below are from the last completed crawl."}</p>}
          {o.latestRun?.status === "failed" && o.latestRun.failure_reason && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{o.latestRun.failure_reason}</p>}
        </div>
        <div className="grid gap-2 justify-items-end">
        <CrawlButton org={org} project={project} activeRun={o.latestRun?.id} activeStatus={o.latestRun?.status} disabledReason={o.crawlable ? undefined : at("sampleProject")} />
        {!o.isDemo && <><ShareControl org={org} project={project} /><ShareDownload org={org} project={project} /><WhiteLabelButton org={org} project={project} locale={locale} label={ar ? "تقرير بعلامتك" : "White-label report"} /></>}
        </div>
      </div>

      {cl.ok && !o.isDemo && <ChecklistWidget steps={cl.data.steps} locale={locale} labels={{ title: ot("title"), done: ot("done"), dismiss: ot("dismiss"), show: ot("show"), skip: ot("skip"), steps: { site: { label: ot("site"), href: "/projects" }, audit: { label: ot("audit"), href: "/site-health" }, google: { label: ot("google"), href: "/setup" }, keywords: { label: ot("keywords"), href: "/keywords" }, prompts: { label: ot("prompts"), href: "/geo/prompts" }, team: { label: ot("team"), href: "/team" } } }} optional={["google", "team"]} />}
      {!expert && <WorkflowHome locale={locale} />}
      <ToolCards org={org} project={project} locale={locale} />

      {easy.ok && (
        <div className="grid gap-6 lg:grid-cols-2">
          <DoNextCard locale={locale} items={easy.data.doNext} hasCrawl={easy.data.hasCrawl} />
          <ProgressCard locale={locale} progress={easy.data.progress} />
        </div>
      )}
      {easy.ok && easy.data.hasCrawl && easy.data.doNext.length === 0 && open === 0 && (
        <div className="card text-center" data-testid="empty-clean"><p>{et("noIssues")}</p></div>
      )}

      {q3res?.ok && (() => { const q = q3res.data; const n = (v: number | null) => (v === null ? "—" : v.toLocaleString(locale)); const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 1000) / 10}%`); return (
        <div className="grid gap-3 md:grid-cols-3" aria-label={ar ? "ثلاثة أسئلة" : "Three questions"}>
          <Link href={L("/geo")} className="card block hover:border-[var(--accent)]">
            <div className="text-xs text-[var(--muted)]">{ar ? "هل يستشهد بنا الذكاء الاصطناعي؟" : "Are we cited by AI?"}</div>
            <div className="mt-1 text-2xl font-semibold">{pct(q.citedByAi.citationRate)}</div>
            <div className="text-xs text-[var(--muted)]">{q.citedByAi.answers === null ? (ar ? "لا إجابات مجمّعة بعد" : "No collected answers yet") : (ar ? `من ${q.citedByAi.answers} إجابة (٢٨ يومًا)` : `of ${q.citedByAi.answers} answers (28 days)`)}</div>
          </Link>
          <Link href={L("/site-health")} className="card block hover:border-[var(--accent)]">
            <div className="text-xs text-[var(--muted)]">{ar ? "هل يطابق المحتوى النية؟" : "Does content match intent?"}</div>
            <div className="mt-1 text-sm">{ar ? "صفحات تجارية بلا دعوة للإجراء" : "Commercial pages with no call to action"}: <b>{n(q.contentMatchesIntent.ctaMissingPages)}</b></div>
            <div className="text-sm">{ar ? "فجوات أسفل القمع" : "Bottom-of-funnel gaps"}: <b>{n(q.contentMatchesIntent.bofuGaps)}</b></div>
          </Link>
          <Link href={L("/proof")} className="card block hover:border-[var(--accent)]">
            <div className="text-xs text-[var(--muted)]">{ar ? "ما الدليل الذي نعرضه؟" : "What proof do we show?"}</div>
            <div className="mt-1 text-sm">{ar ? "صفحات ببيانات" : "Pages with data"}: <b>{n(q.proofWeShow.data)}</b> · {ar ? "أمثلة" : "examples"}: <b>{n(q.proofWeShow.examples)}</b> · {ar ? "مؤلفون" : "authors"}: <b>{n(q.proofWeShow.authors)}</b></div>
            <div className="text-xs text-[var(--muted)]">{q.proofWeShow.pages === null ? (ar ? "لا زحف بعد" : "No crawl yet") : (ar ? `من ${q.proofWeShow.pages} صفحة` : `of ${q.proofWeShow.pages} pages`)}</div>
          </Link>
        </div>); })()}

      <div>
        <h2 className="mb-2 font-medium">{t("bySeverity")}<InfoTip text={et("tipSeverity")} label={et("helpMetric")} /></h2>
        {open === 0 ? <p className="text-[var(--muted)]">{t("noFindings")}</p> : (
          <div className="grid gap-3 sm:grid-cols-3">
            {sev.map((s) => (
              <Link key={s} href={L(`/site-health?severity=${s}`)} className="card block hover:border-[var(--accent)]">
                <SeverityChip severity={s} />
                <div className="mt-2 text-3xl font-semibold">{(o.findings.bySeverity[s] ?? 0).toLocaleString(locale)}</div>
                <div className="text-xs text-[var(--muted)]">{ar ? "صفحات متأثرة" : "pages affected"} · {t(s)}</div>
                {expert && <div className="text-xs text-[var(--muted)]">{(o.findings.rulesBySeverity[s] ?? 0).toLocaleString(locale)} {ar ? "قواعد" : "rules"}</div>}
              </Link>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t("sampleNote")}</p>
      </div>

      {sugg.ok && <Suggestions org={org} project={project} items={sugg.data} ar={ar} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-medium">{t("topActions")}<InfoTip text={et("tipPages")} label={et("helpMetric")} /></h2>
          {top.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("noActions")}</p> : (
            <ol className="grid gap-1 text-sm">
              {top.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-1.5">
                  <span className="flex items-center gap-2">{a.severity && <SeverityChip severity={a.severity} />}{a.title}</span>
                  {a.affected_count != null && <span className="shrink-0 text-[var(--muted)]">{at("pages", { n: a.affected_count })}</span>}
                </li>
              ))}
            </ol>
          )}
          <Link href={L("/actions")} className="mt-2 inline-block text-sm text-[var(--accent)]">{t("viewAll")}</Link>
        </div>
        <div className="card">
          <h2 className="mb-2 font-medium">{t("aiChecks")}<InfoTip text={et("tipAi")} label={et("helpMetric")} /></h2>
          <ul className="grid gap-1 text-sm">
            {o.aiReadiness.map((c) => (
              <li key={c.ruleId} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-1.5">
                <span><span className="block">{at(`${c.ruleId}.label`)}{c.affected ? ` (${c.affected})` : ""}</span><span className="block text-xs text-[var(--muted)]">{at(`${c.ruleId}.meaning`)}</span></span>
                <StatusChip kind={c.status === "not_applicable" ? "unknown" : c.status} label={c.status === "not_applicable" ? at("notApplicable") : t(c.status)} />
              </li>
            ))}
          </ul>
          {o.aiReadiness.every((c) => c.status === "unknown") && <p className="mt-2 text-xs text-[var(--muted)]">{t("runFirst")}</p>}
        </div>
      </div>

      {expert && o.analytics && o.analytics.aiSources.length > 0 && (
        <div className="card">
          <h2 className="mb-2 font-medium">{at("convTitle")}</h2>
          <table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1.5 text-start">{at("convSource")}</th><th className="py-1.5 text-start">{t("sessions")}<InfoTip text={et("tipSessions")} label={et("helpMetric")} /></th><th className="py-1.5 text-start">{t("keyEvents")}<InfoTip text={et("tipKeyEvents")} label={et("helpMetric")} /></th><th className="py-1.5 text-start">{at("convRate")}</th></tr></thead>
            <tbody>{o.analytics.aiSources.map((s) => (
              <tr key={s.source} className="border-b border-[var(--border)]"><td className="py-1.5">{s.source}</td><td className="py-1.5">{s.sessions.toLocaleString(locale)}</td><td className="py-1.5">{s.keyEvents.toLocaleString(locale)}</td><td className="py-1.5">{s.conversionRate === null ? "—" : `${(s.conversionRate * 100).toFixed(1)}%`}</td></tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-[var(--muted)]">{at("convNote")}</p>
        </div>
      )}

      {expert && <div className="card">
        <h2 className="mb-2 font-medium">{at("botsTitle")}<InfoTip text={et("tipBots")} label={et("helpMetric")} /></h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2 sm:gap-x-8">
          {o.aiBots.map((b) => (
            <li key={b.bot} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-1.5">
              <span>{b.bot}</span><StatusChip kind={b.access === "allowed" ? "pass" : b.access === "blocked" ? "fail" : "unknown"} label={at(b.access)} />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-[var(--muted)]">{at("botsNote")}</p>
      </div>}

      <div className="card">
        <h2 className="mb-2 font-medium">{t("blockers")}<InfoTip text={et("tipBlockers")} label={et("helpMetric")} /></h2>
        {o.blockers.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("noBlockers")}</p> : (
          <ul className="grid gap-1 text-sm">
            {o.blockers.map((b) => (
              <li key={b.id} className="flex items-center gap-3 border-b border-[var(--border)] py-1.5">
                <SeverityChip severity={b.severity} />
                <Link href={L(`/findings/${b.id}`)} className="text-[var(--accent)]">{b.title ?? b.rule_id}</Link>
                <span className="text-[var(--muted)]">{expert ? `${b.template_key} · ` : ""}{b.affected_count}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
