import type { ReactNode } from "react";

/** Page title with a one-line explanation; the primary action (if any) always sits at the end of the row. */
export function PageHeader({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3" data-testid="page-header">
      <div className="min-w-0"><h1 className="text-2xl font-semibold">{title}</h1>{sub && <p className="mt-1 text-sm text-[var(--muted)]">{sub}</p>}</div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}
