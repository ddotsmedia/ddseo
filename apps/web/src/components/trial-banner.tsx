import Link from "next/link";

export interface TrialView { state: "active" | "expired" | "ended"; daysLeft: number; day: number; cta: boolean }
export interface TrialLabels { daysLeft: string; cta: string; ended: string; upgrade: string }

/** "Trial: N days left" strip. The Upgrade / enter-key CTA shows from day 5 (and stays through day 7). After the trial it says so once, kindly; data is kept. Pure render, no hooks. */
export function TrialBanner({ trial, labels, href }: { trial: TrialView; labels: TrialLabels; href: string }) {
  if (trial.state !== "active") return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-xs md:px-6" data-testid="trial-banner" data-state="ended" role="note">
      <span>{labels.ended}</span><Link href={href} className="font-medium text-[var(--accent)] underline">{labels.upgrade}</Link>
    </div>
  );
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-1.5 text-xs md:px-6 ${trial.cta ? "bg-[var(--warn-bg)] dark:bg-amber-950" : "bg-[var(--surface)]"}`} data-testid="trial-banner" data-state="active" data-day={trial.day} role="note">
      <span>{labels.daysLeft}</span>
      {trial.cta && <Link href={href} className="font-medium text-[var(--accent)] underline" data-testid="trial-cta">{labels.cta}</Link>}
    </div>
  );
}
