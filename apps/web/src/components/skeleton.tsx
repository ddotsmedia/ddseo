/** Grey placeholder blocks shown while a page renders. */
export function Skeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className="grid gap-3" data-testid="page-loading">
      <div className="skeleton h-8 w-1/3" />
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-20 w-full" />)}
      <span className="sr-only">{label}</span>
    </div>
  );
}
