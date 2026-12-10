"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const strip = (p: string) => p.replace(/^\/(en|ar)(?=\/|$)/, "").replace(/\/$/, "") || "/";

/** Overview > Section > Page, built from the sidebar/tab labels the server passes in. Hidden on the Overview itself. */
export function Breadcrumbs({ locale, labels, home }: { locale: string; labels: Record<string, string>; home: string }) {
  const path = strip(usePathname() ?? "/");
  if (path === "/") return null;
  const parts = path.split("/").filter(Boolean);
  const crumbs: { href: string; label: string }[] = [];
  let acc = "";
  for (const seg of parts) { acc += `/${seg}`; const label = labels[acc]; if (label) crumbs.push({ href: acc, label }); }
  if (crumbs.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-3 text-xs text-[var(--muted)]" data-testid="breadcrumbs">
      <ol className="flex flex-wrap items-center gap-1.5">
        <li><Link href={`/${locale}`} className="hover:underline">{home}</Link></li>
        {crumbs.map((c, i) => <li key={c.href} className="flex items-center gap-1.5"><span aria-hidden>›</span>{i === crumbs.length - 1 ? <span aria-current="page" className="text-[var(--fg)]">{c.label}</span> : <Link href={`/${locale}${c.href}`} className="hover:underline">{c.label}</Link>}</li>)}
      </ol>
    </nav>
  );
}
