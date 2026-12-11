import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { UsageMeters, type Meter } from "./usage-meters";
import { appPath } from "@/lib/paths";

type Tools = {
  audit: { state: string; pages?: number; urgent?: number }; rank: { state: string; tracked?: number; top10?: number };
  ai: { state: string; answers?: number; mentionRate?: number }; backlinks: { state: string; domains?: number }; local: { state: string; checks?: number };
};
type Plan = { tier: string; meters: Meter[]; unlimited: boolean };

/** Project dashboard: one card per tool with its headline number or a single "Set up" button; "Limits" shows what is left. */
export async function ToolCards({ org, project, locale }: { org: string; project: string; locale: string }) {
  const t = await getTranslations("toolsUi");
  const [res, plan] = await Promise.all([apiGet<Tools>(`/api/projects/${project}/tools`, org), apiGet<Plan>("/api/plan", org)]);
  if (!res.ok) return null;
  const d = res.data, n = (v: number | undefined) => (v ?? 0).toLocaleString(locale), L = (p: string) => appPath(locale, p);
  const cards: { key: string; title: string; href: string; ready: boolean; head: string; sub: string; setup: string }[] = [
    { key: "audit", title: t("audit"), href: "/site-health", ready: d.audit.state === "ready", head: t("auditHead", { n: n(d.audit.pages) }), sub: d.audit.urgent ? t("auditUrgent", { n: n(d.audit.urgent) }) : t("auditClean"), setup: t("auditSetup") },
    { key: "rank", title: t("rank"), href: "/keywords", ready: d.rank.state === "ready", head: t("rankHead", { n: n(d.rank.tracked) }), sub: t("rankSub", { n: n(d.rank.top10) }), setup: t("rankSetup") },
    { key: "ai", title: t("ai"), href: "/geo", ready: d.ai.state === "ready", head: d.ai.state === "ready" ? `${d.ai.mentionRate}%` : "", sub: d.ai.state === "waiting" ? t("aiWaiting") : t("aiSub", { n: n(d.ai.answers) }), setup: t("aiSetup") },
    { key: "backlinks", title: t("backlinks"), href: "/backlinks", ready: d.backlinks.state === "ready", head: t("backlinksHead", { n: n(d.backlinks.domains) }), sub: t("backlinksSub"), setup: t("backlinksSetup") },
    { key: "local", title: t("local"), href: "/local", ready: d.local.state === "ready", head: t("localHead", { n: n(d.local.checks) }), sub: t("localSub"), setup: t("localSetup") },
  ];
  return (
    <section aria-label={t("title")} data-testid="tool-cards">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="font-medium">{t("title")}</h2>
        {plan.ok && !plan.data.unlimited && (
          <details className="relative"><summary className="btn btn-ghost cursor-pointer list-none" data-testid="limits-button">{t("limits")}</summary>
            <div className="card absolute end-0 z-10 mt-1 grid w-80 max-w-[85vw] gap-3 shadow-lg"><UsageMeters meters={plan.data.meters} locale={locale} /><Link href={L("/plan")} className="text-sm text-[var(--accent)] underline">{plan.data.tier === "free" ? t("upgrade") : t("plan")}</Link></div></details>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.key} className="card flex flex-col justify-between gap-2" data-testid={`tool-${c.key}`}>
            <div className="text-xs text-[var(--muted)]">{c.title}</div>
            {c.ready ? <><Link href={L(c.href)} className="text-xl font-semibold hover:underline">{c.head}</Link><div className="text-xs text-[var(--muted)]">{c.sub}</div></>
              : c.key === "ai" && d.ai.state === "waiting" ? <><div className="text-sm">{c.sub}</div><Link href={L(c.href)} className="text-sm text-[var(--accent)] underline">{t("open")}</Link></>
              : <Link href={L(c.href)} className="btn btn-ghost w-fit">{c.setup}</Link>}
          </div>
        ))}
      </div>
    </section>
  );
}
