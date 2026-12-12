"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { appPath } from "@/lib/paths";

export type ChecklistStep = { id: string; done: boolean };
type Labels = { title: string; done: string; dismiss: string; show: string; skip?: string; steps: Record<string, { label: string; href: string }> };
const SKIP_KEY = "ddseo_checklist_skipped";

/** Getting-started wizard (6 steps, plan 2S). Progress comes from the data, so it resumes by itself on any device. Optional steps can be skipped (remembered per browser); the whole card can be hidden. */
export function ChecklistWidget({ steps, locale, labels, optional = [] }: { steps: ChecklistStep[]; locale: string; labels: Labels; optional?: string[] }) {
  const [hidden, setHidden] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => { try { setHidden(localStorage.getItem("ddseo_checklist_dismissed") === "1"); setSkipped(JSON.parse(localStorage.getItem(SKIP_KEY) ?? "[]")); } catch { /* storage blocked: keep showing */ } }, []);
  const isDone = (s: ChecklistStep) => s.done || skipped.includes(s.id);
  const n = steps.filter(isDone).length;
  if (n === steps.length) return null;
  const skip = (id: string) => { const next = [...skipped, id]; setSkipped(next); try { localStorage.setItem(SKIP_KEY, JSON.stringify(next)); } catch { /* ignore */ } };
  if (hidden) return <button type="button" className="btn btn-ghost w-fit" onClick={() => { setHidden(false); try { localStorage.removeItem("ddseo_checklist_dismissed"); } catch { /* ignore */ } }}>{labels.show} ({n}/{steps.length})</button>;
  return (
    <section className="card" data-testid="onboarding-checklist" aria-label={labels.title}>
      <div className="flex items-center justify-between gap-3"><h2 className="font-medium">{labels.title} <span className="text-sm font-normal text-[var(--muted)]">{n}/{steps.length}</span></h2>
        <button type="button" className="text-sm text-[var(--muted)] underline" onClick={() => { setHidden(true); try { localStorage.setItem("ddseo_checklist_dismissed", "1"); } catch { /* ignore */ } }}>{labels.dismiss}</button></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]" role="progressbar" aria-label={labels.title} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={n}><div className="h-full bg-[var(--accent)]" style={{ width: `${(n / steps.length) * 100}%` }} /></div>
      <ol className="mt-3 grid gap-1.5 text-sm">{steps.map((s) => { const l = labels.steps[s.id]; if (!l) return null; const d = isDone(s); return (
        <li key={s.id} className="flex flex-wrap items-center gap-2"><span aria-hidden className={d ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{d ? "✓" : "○"}</span>{d ? <span className="text-[var(--muted)] line-through">{l.label}</span> : <Link href={appPath(locale, l.href)} className="text-[var(--accent)] hover:underline">{l.label}</Link>}<span className="sr-only">{d ? labels.done : ""}</span>
          {!d && optional.includes(s.id) && labels.skip && <button type="button" className="text-xs text-[var(--muted)] underline" onClick={() => skip(s.id)}>{labels.skip}</button>}</li>); })}</ol>
    </section>
  );
}
