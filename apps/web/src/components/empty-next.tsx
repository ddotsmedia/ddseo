import Link from "next/link";

/** Empty list state: says why it is empty and gives one clear next step (never a blank screen). */
export function EmptyNext({ title, body, cta, href }: { title: string; body: string; cta: string; href: string }) {
  return (
    <div className="card mt-4 grid max-w-xl gap-2" data-testid="empty-next">
      <p className="font-medium">{title}</p>
      <p className="text-sm text-[var(--muted)]">{body}</p>
      <Link href={href} className="btn w-fit text-sm">{cta}</Link>
    </div>
  );
}
