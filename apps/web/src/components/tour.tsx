"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { lp } from "@/lib/paths";

const KEY = "ddseo_tour_done";

/** Short first-sign-in tour (4 steps). Skippable; never shown again once finished or skipped. Needs no data. */
export function Tour({ locale }: { locale: string }) {
  const t = useTranslations("easy");
  const [step, setStep] = useState(-1);
  useEffect(() => { try { if (!localStorage.getItem(KEY)) setStep(0); } catch { /* storage blocked: no tour */ } }, []);
  if (step < 0) return null;
  const done = () => { try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } setStep(-1); };
  const steps = ["tourStep1", "tourStep2", "tourStep3", "tourStep4"] as const;
  return (
    <aside className="tour-card" role="dialog" aria-label={t("tourTitle")} data-testid="tour">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-bright)]">{t("tourTitle")} · {step + 1}/{steps.length}</p>
      <p className="mt-2 text-sm">{t(steps[step]!)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {step < steps.length - 1
          ? <button type="button" className="btn btn-on-dark" onClick={() => setStep(step + 1)}>{t("tourNext")}</button>
          : <button type="button" className="btn btn-on-dark" onClick={done}>{t("tourDone")}</button>}
        <button type="button" className="text-sm underline" onClick={done}>{t("tourSkip")}</button>
        <Link href={`${lp(locale)}/dashboard/guide`} className="ms-auto text-sm" onClick={done}>{t("tourGuide")}</Link>
      </div>
    </aside>
  );
}
