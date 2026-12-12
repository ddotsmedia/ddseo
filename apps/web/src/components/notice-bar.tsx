"use client";
import { useEffect, useState } from "react";
import { VerifyEmailButton } from "./verify-email-button";
import { TrialBanner, type TrialView } from "./trial-banner";
import { isDismissed, markDismissed, type NoticeState } from "@/lib/notice-state";

export type NoticeLabels = { trialDaysLeft: string; trialCta: string; trialEnded: string; upgrade: string; verifyPrompt: string; verifyButton: string; verifySent: string; verifyDevLink: string; verifyFailed: string; dismiss: string };

/** The one account notice (email verification or trial), rendered once from the app shell. Hidden for the rest of the tab once dismissed. */
export function NoticeBar({ state, org, trial, href, labels }: { state: NoticeState; org: string; trial?: TrialView | null; href: string; labels: NoticeLabels }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { store = null; }
    if (isDismissed(store, state)) setHidden(true);
  }, [state]);
  if (hidden) return null;
  const dismiss = () => {
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { store = null; }
    markDismissed(store, state); setHidden(true);
  };
  const body = state === "emailUnverified"
    ? (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-xs md:px-6" data-testid="verify-banner" role="note">
        <span>{labels.verifyPrompt}</span>
        <VerifyEmailButton org={org} labels={{ button: labels.verifyButton, sent: labels.verifySent, devLink: labels.verifyDevLink, failed: labels.verifyFailed }} />
      </div>
    )
    : trial && <TrialBanner trial={trial} href={href} labels={state === "trialActive" ? { daysLeft: labels.trialDaysLeft, cta: labels.trialCta, ended: "", upgrade: labels.upgrade } : { daysLeft: "", cta: "", ended: labels.trialEnded, upgrade: labels.upgrade }} />;
  return (
    <div className="flex items-start" data-notice={state}>
      <div className="min-w-0 flex-1">{body}</div>
      <button type="button" onClick={dismiss} className="btn btn-ghost shrink-0 !px-2 !py-0.5 text-xs" data-testid="notice-dismiss">{labels.dismiss}</button>
    </div>
  );
}
