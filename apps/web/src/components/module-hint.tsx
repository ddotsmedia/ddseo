"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";

const strip = (p: string) => p.replace(/^\/(en|ar)(?=\/|$)/, "").replace(/\/$/, "") || "/";
export type Hint = { title: string; body: string; href: string; cta: string };

/** "What's next" on a module's first visit. Remembered per browser; dismiss any time. */
export function ModuleHint({ hints, locale, close }: { hints: Record<string, Hint>; locale: string; close: string }) {
  const seg = strip(usePathname() ?? "/").split("/")[1] ?? "";
  const hint = hints[seg];
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(false);
    if (!hint) return;
    try { if (localStorage.getItem(`ddseo_hint_${seg}`)) return; localStorage.setItem(`ddseo_hint_${seg}`, "1"); } catch { return; }
    setShow(true);
  }, [seg, hint]);
  if (!hint || !show) return null;
  return (
    <aside className="card mb-4 flex flex-wrap items-start justify-between gap-3 border-[var(--accent)]" role="note" data-testid="module-hint">
      <div className="min-w-0"><p className="text-sm font-medium">{hint.title}</p><p className="mt-0.5 text-sm text-[var(--muted)]">{hint.body}</p>{hint.href && <Link href={`/${locale}${hint.href}`} className="mt-1 inline-block text-sm text-[var(--accent)] underline">{hint.cta}</Link>}</div>
      <button type="button" className="btn btn-ghost" onClick={() => setShow(false)}>{close}</button>
    </aside>
  );
}
