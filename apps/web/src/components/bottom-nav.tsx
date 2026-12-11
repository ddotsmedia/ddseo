"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { appPath, stripDash } from "@/lib/paths";

export type BottomItem = { href: string; label: string };

/** Phone bottom bar (under md, CSS in globals.css): five key items; the fifth opens the Ctrl+K palette. Links are plain <a> elements. */
export function BottomNav({ locale, items, searchLabel, label }: { locale: string; items: BottomItem[]; searchLabel: string; label: string }) {
  const path = stripDash(usePathname() ?? "/");
  return (
    <nav className="bottom-nav" aria-label={label} data-testid="bottom-nav">
      {items.map((i) => {
        const h = stripDash(i.href);
        const on = h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`);
        return <Link key={i.href} href={appPath(locale, i.href)} aria-current={on ? "page" : undefined}>{i.label}</Link>;
      })}
      <button type="button" aria-label={searchLabel} onClick={() => window.dispatchEvent(new Event("ddseo:palette"))}>{searchLabel}</button>
    </nav>
  );
}
