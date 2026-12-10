"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; title?: string; external?: boolean };
export type NavGroup = { title?: string; items: NavItem[] };

const strip = (p: string) => p.replace(/^\/(en|ar)(?=\/|$)/, "").replace(/\/$/, "") || "/";

/** Sidebar links with an active state. Plain <a> elements inside <nav>, so the post-deploy smoke can click every one. */
export function SideNav({ groups, locale }: { groups: NavGroup[]; locale: string }) {
  const path = strip(usePathname() ?? "/");
  const active = (href: string) => { const h = strip(href.split("#")[0]!); return h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`); };
  void locale;
  return (
    <nav className="grid gap-0.5" aria-label="Main">
      {groups.map((g, i) => (
        <div key={i} className="grid gap-0.5">
          {g.title && <p className="mt-4 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--on-dark-muted)]">{g.title}</p>}
          {g.items.map((it) => {
            const on = !it.external && active(it.href);
            return <Link key={it.href + it.label} className={`nav-item${on ? " is-active" : ""}`} aria-current={on ? "page" : undefined} href={it.href} title={it.title}>{it.label}</Link>;
          })}
        </div>
      ))}
    </nav>
  );
}

export type TabGroup = { match: string[]; tabs: { href: string; label: string }[] };

/** Sub-pages of a module as tabs: shown on every page that belongs to the module (path without locale). */
export function ModuleTabs({ groups, locale, hidden }: { groups: TabGroup[]; locale: string; hidden?: boolean }) {
  const path = strip(usePathname() ?? "/");
  if (hidden) return null;
  const g = groups.find((x) => x.match.some((m) => path === m || path.startsWith(`${m}/`)));
  if (!g) return null;
  return (
    <nav className="tabs" aria-label="Module sections" data-testid="module-tabs">
      {g.tabs.map((t) => { const on = path === t.href || (path.startsWith(`${t.href}/`) && !g.tabs.some((o) => o.href !== t.href && o.href.length > t.href.length && (path === o.href || path.startsWith(`${o.href}/`)))); return <Link key={t.href} href={`/${locale}${t.href}`} className={`tab${on ? " is-active" : ""}`} aria-current={on ? "page" : undefined}>{t.label}</Link>; })}
    </nav>
  );
}
