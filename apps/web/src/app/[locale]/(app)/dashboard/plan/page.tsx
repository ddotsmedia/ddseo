import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { PageHeader } from "@/components/page-header";
import { UsageMeters, type Meter } from "@/components/usage-meters";
import { RedeemForm, RenewalButton } from "../licence/licence-client";
import { VerifySite } from "./verify-site";
import { lp } from "@/lib/paths";

type Plan = { tier: "free" | "growth" | "internal"; verified: boolean; licence: string; meters: Meter[]; unlimited: boolean; verifiedCrawlPages: number; upgrade: boolean };
type Lic = { state: string; daysLeft: number | null; expiresAt: string | null; deleteAfter: string | null };
type Ver = { verified: boolean; method: string | null; domain: string; metaTag: string; txtValue: string; unlocks: number };

/** Settings > Plan: what you have, what is left, and the licence key as an upgrade (never a wall). */
export default async function PlanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("planUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const [plan, lic, ver] = await Promise.all([apiGet<Plan>("/api/plan", org), apiGet<Lic>("/api/licence", org), project ? apiGet<Ver>(`/api/projects/${project}/verification`, org) : Promise.resolve(null)]);
  if (!plan.ok || !lic.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  const p = plan.data, l = lic.data;
  return (
    <section className="mx-auto grid max-w-2xl gap-5" data-testid="plan-page">
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="card grid gap-2">
        <div className="flex flex-wrap items-center gap-2"><span className="chip" data-testid="tier">{t(`tier.${p.tier}`)}</span>{l.state === "active" && <span className="text-sm text-[var(--muted)]">{t("daysLeft", { n: l.daysLeft ?? 0 })} · {t("expires", { date: new Date(l.expiresAt!).toLocaleDateString(locale) })}</span>}</div>
        <p className="text-sm text-[var(--muted)]">{t(`tierBody.${p.tier}`)}</p>
        {l.state === "expired" && <p className="text-sm text-[var(--muted)]">{t("readOnly", { date: l.deleteAfter ? new Date(l.deleteAfter).toLocaleDateString(locale) : "" })}</p>}
        {(l.state === "expired" || (l.state === "active" && (l.daysLeft ?? 99) <= 15)) && <div><RenewalButton org={org} /></div>}
      </div>
      {!p.unlimited && <div className="card grid gap-3"><h2 className="font-medium">{t("usage")}</h2><UsageMeters meters={p.meters} locale={locale} /><p className="text-xs text-[var(--muted)]">{t("usageNote")}</p></div>}
      {(p.tier === "free" || p.upgrade) && (
        <div className="card grid gap-3" data-testid="upgrade-card">
          <h2 className="font-medium">{t("upgradeTitle")}</h2>
          <p className="text-sm text-[var(--muted)]">{t("upgradeBody")}</p>
          <RedeemForm org={org} />
          <p className="text-sm text-[var(--muted)]">{t("noKey")} <Link className="underline" href={`${lp(locale)}/request-licence`}>{t("requestKey")}</Link></p>
        </div>
      )}
      {p.tier === "free" && ver?.ok && project && (
        <div className="card grid gap-3"><h2 className="font-medium">{t("verifyTitle", { n: ver.data.unlocks })}</h2><p className="text-sm text-[var(--muted)]">{t("verifyBody")}</p><VerifySite org={org} project={project} info={ver.data} /></div>
      )}
    </section>
  );
}
