import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, fmtUsd, tx } from "@/components/admin-server";
import { ProviderControls } from "@/components/admin-ui";
import { InfoTip } from "@/components/info-tip";

type P = { id: string; label: string; status: string; needs: string[]; enabled: boolean; capUsd: number | null; spendTodayUsd: number; spendMonthUsd: number; callsMonth: number; lastError: string | null };

export default async function Providers({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<P[]>("/api/admin/providers");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load providers.", "تعذر تحميل المزوّدين.")}</p>;
  return (
    <>
      <PageTitle sub={t("The kill switch and the monthly cap stop new paid calls for that provider immediately. Missing keys are listed by name only; values are never shown.", "مفتاح الإيقاف والحد الشهري يوقفان الاستدعاءات المدفوعة الجديدة فوراً. المفاتيح الناقصة تُذكر بأسمائها فقط ولا تُعرض قيمها.")}>{t("Providers", "المزوّدون")}</PageTitle>
      <ul className="grid gap-3">
        {r.data.map((p) => (
          <li key={p.id} className="card grid gap-2 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{p.label}<InfoTip text={t("Switch off to stop new paid calls to this provider at once. The monthly cap stops them when the spend reaches it.", "الإيقاف يمنع الاستدعاءات المدفوعة الجديدة لهذا المزوّد فوراً. الحد الشهري يوقفها عند بلوغ الإنفاق له.")} /></span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${p.status === "configured" ? "bg-[var(--accent-tint)] text-[var(--accent)]" : "bg-[var(--background)] text-[var(--muted)]"}`}>{p.status === "configured" ? t("Configured", "مُعدّ") : t("Not configured", "غير مُعدّ")}</span>
                {!p.enabled && <span className="rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-xs text-[var(--danger)]">{t("Switched off", "موقوف")}</span>}
              </div>
              <p className="mt-1 text-sm text-[var(--muted)]">{t("Today", "اليوم")} {fmtUsd(p.spendTodayUsd)} · {t("month", "الشهر")} {fmtUsd(p.spendMonthUsd)} · {p.callsMonth} {t("calls", "استدعاء")}{p.capUsd ? ` · ${t("cap", "الحد")} ${fmtUsd(p.capUsd)}` : ""}</p>
              {p.needs.length > 0 && <p className="mt-1 text-xs text-[var(--muted)]">{t("Needs", "يحتاج")}: <span className="font-mono">{p.needs.join(", ")}</span></p>}
              {p.lastError && <p role="alert" className="mt-1 text-xs text-[var(--danger)]">{t("Last error", "آخر خطأ")}: {p.lastError}</p>}
            </div>
            <ProviderControls id={p.id} enabled={p.enabled} capUsd={p.capUsd} labels={{ on: t("Switch on", "تشغيل"), off: t("Switch off", "إيقاف"), cap: t("Monthly cap (USD)", "الحد الشهري (دولار)"), save: t("Save cap", "حفظ الحد"), saved: t("Saved.", "تم الحفظ.") }} />
          </li>
        ))}
      </ul>
    </>
  );
}
