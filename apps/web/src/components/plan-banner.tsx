import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { apiGet } from "@/lib/api";
import type { Meter } from "./usage-meters";
import { lp } from "@/lib/paths";
import type { TrialView } from "./trial-banner";
import { NoticeBar } from "./notice-bar";
import { noticeState } from "@/lib/notice-state";

/** Slim, non-blocking upgrade bar on the free plan. Email and trial states render as the single NoticeBar instead (never both). */
export async function PlanBanner({ org, locale }: { org: string; locale: string }) {
  const res = await apiGet<{ tier: string; meters: Meter[]; trial?: TrialView | null; emailVerified?: boolean }>("/api/plan", org);
  if (!res.ok) return null;
  const t = await getTranslations("planUi");
  const state = noticeState(res.data);
  if (state) return <NoticeBar state={state} org={org} trial={res.data.trial} href={`${lp(locale)}/dashboard/plan`} labels={{ trialDaysLeft: t("trialDaysLeft", { n: res.data.trial?.daysLeft ?? 0 }), trialCta: t("trialCta"), trialEnded: t("trialEnded"), upgrade: t("upgradeLink"), verifyPrompt: t("verifyPrompt"), verifyButton: t("verifyButton"), verifySent: t("verifySent"), verifyDevLink: t("verifyDevLink"), verifyFailed: t("verifyFailed"), dismiss: t("dismissNotice") }} />;
  if (res.data.tier !== "free") return null;
  const tight = [...res.data.meters].filter((m) => m.limit > 0).sort((a, b) => b.used / b.limit - a.used / a.limit)[0];
  const close = tight && tight.used / tight.limit >= 0.8;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-xs md:px-6" data-testid="plan-banner" role="note">
      <span>{close ? t("bannerClose", { label: t(`label.${tight!.kind}`), used: tight!.used, limit: tight!.limit }) : t("banner")}</span>
      <Link href={`${lp(locale)}/dashboard/plan`} className="font-medium text-[var(--accent)] underline">{t("upgradeLink")}</Link>
    </div>
  );
}
