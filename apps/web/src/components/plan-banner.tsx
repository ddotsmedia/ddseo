import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { apiGet } from "@/lib/api";
import type { Meter } from "./usage-meters";
import { lp } from "@/lib/paths";

/** Slim, non-blocking upgrade bar on the free plan. Names the tightest limit when one is close; never blocks anything. */
export async function PlanBanner({ org, locale }: { org: string; locale: string }) {
  const res = await apiGet<{ tier: string; meters: Meter[] }>("/api/plan", org);
  if (!res.ok || res.data.tier !== "free") return null;
  const t = await getTranslations("planUi");
  const tight = [...res.data.meters].filter((m) => m.limit > 0).sort((a, b) => b.used / b.limit - a.used / a.limit)[0];
  const close = tight && tight.used / tight.limit >= 0.8;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-xs md:px-6" data-testid="plan-banner" role="note">
      <span>{close ? t("bannerClose", { label: t(`label.${tight!.kind}`), used: tight!.used, limit: tight!.limit }) : t("banner")}</span>
      <Link href={`${lp(locale)}/dashboard/plan`} className="font-medium text-[var(--accent)] underline">{t("upgradeLink")}</Link>
    </div>
  );
}
