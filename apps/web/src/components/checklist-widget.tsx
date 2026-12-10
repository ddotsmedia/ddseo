"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

export type ChecklistStep = { id: string; done: boolean };
type Labels = { title: string; done: string; dismiss: string; show: string; steps: Record<string, { label: string; href: string }> };

/** Five-step onboarding checklist. Dismissible (remembered per browser); reappears nowhere once everything is done. */
export function ChecklistWidget({ steps, locale, labels }: { steps: ChecklistStep[]; locale: string; labels: Labels }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(localStorage.getItem("ddseo_checklist_dismissed") === "1"); } catch { /* storage blocked: keep showing */ } }, []);
  const n = steps.filter((s) => s.done).length;
  if (n === steps.length) return null;
  if (hidden) return <button type="button" className="btn btn-ghost w-fit" onClick={() => { setHidden(false); try { localStorage.removeItem("ddseo_checklist_dismissed"); } catch { /* ignore */ } }}>{labels.show} ({n}/{steps.length})</button>;
  return (
    <section className="card" data-testid="onboarding-checklist" aria-label={labels.title}>
      <div className="flex items-center justify-between gap-3"><h2 className="font-medium">{labels.title} <span className="text-sm font-normal text-[var(--muted)]">{n}/{steps.length}</span></h2>
        <button type="button" className="text-sm text-[var(--muted)] underline" onClick={() => { setHidden(true); try { localStorage.setItem("ddseo_checklist_dismissed", "1"); } catch { /* ignore */ } }}>{labels.dismiss}</button></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full bg-[var(--accent)]" style={{ width: `${(n / steps.length) * 100}%` }} /></div>
      <ol className="mt-3 grid gap-1.5 text-sm">{steps.map((s) => { const l = labels.steps[s.id]; if (!l) return null; return (
        <li key={s.id} className="flex items-center gap-2"><span aria-hidden className={s.done ? "text-emerald-600" : "text-[var(--muted)]"}>{s.done ? "✓" : "○"}</span>{s.done ? <span className="text-[var(--muted)] line-through">{l.label}</span> : <Link href={`/${locale}${l.href}`} className="text-[var(--accent)] hover:underline">{l.label}</Link>}<span className="sr-only">{s.done ? labels.done : ""}</span></li>); })}</ol>
    </section>
  );
}
