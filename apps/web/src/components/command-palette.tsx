"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { get, setCtx } from "@/lib/client";
import { lp, stripLocale } from "@/lib/paths";

type Item = { key: string; group: "pages" | "projects" | "findings"; label: string; hint?: string; run: () => void };
type PageLink = { href: string; label: string };

/** Ctrl/Cmd+K: jump to any page, project or finding. Findings are searched on the server as you type. */
export function CommandPalette({ locale, pages, projects, org, project }: { locale: string; pages: PageLink[]; projects: { id: string; name: string }[]; org?: string; project?: string }) {
  const t = useTranslations("easy");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; title: string | null; rule_id: string; severity: string }[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (stripLocale(window.location.pathname).startsWith("/admin")) return;   // the admin panel has its own search (Ctrl/Cmd+K)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      else if (e.key === "Escape") setOpen(false);
    };
    const ext = () => setOpen(true);
    window.addEventListener("keydown", key); window.addEventListener("ddseo:palette", ext);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("ddseo:palette", ext); };
  }, []);
  useEffect(() => { if (open) { setQ(""); setSel(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => {
    if (!open || !org || !project || q.trim().length < 2) { setHits([]); return; }
    let live = true;
    const id = setTimeout(async () => { const r = await get(`/api/projects/${project}/search?q=${encodeURIComponent(q.trim())}`, org); if (live && Array.isArray(r)) setHits(r); }, 200);
    return () => { live = false; clearTimeout(id); };
  }, [q, open, org, project]);

  const go = (href: string) => { setOpen(false); router.push(href); };
  const items = useMemo<Item[]>(() => {
    const n = q.trim().toLowerCase();
    const m = (s: string) => !n || s.toLowerCase().includes(n);
    return [
      ...pages.filter((p) => m(p.label)).slice(0, 8).map((p): Item => ({ key: `p:${p.href}`, group: "pages", label: p.label, run: () => go(p.href) })),
      ...projects.filter((p) => m(p.name)).slice(0, 5).map((p): Item => ({ key: `j:${p.id}`, group: "projects", label: p.name, run: () => { if (org) setCtx(org, p.id); setOpen(false); router.push(`${lp(locale)}/dashboard`); router.refresh(); } })),
      ...hits.map((f): Item => ({ key: `f:${f.id}`, group: "findings", label: f.title ?? f.rule_id, hint: f.severity, run: () => go(`${lp(locale)}/dashboard/findings/${f.id}`) })),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, pages, projects, hits, org, locale]);

  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); items[sel]?.run(); }
  };
  const groups = (["pages", "projects", "findings"] as const).map((g) => ({ g, rows: items.filter((i) => i.group === g) })).filter((x) => x.rows.length);
  const label: Record<string, string> = { pages: t("searchPages"), projects: t("searchProjects"), findings: t("searchFindings") };
  return (
    <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }} data-testid="palette">
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("searchButton")} onKeyDown={onKey}>
        <input ref={input} className="palette-input" value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} />
        <div className="palette-list" role="listbox">
          {items.length === 0 && <p className="p-4 text-sm text-[var(--muted)]">{t("searchEmpty")}</p>}
          {groups.map(({ g, rows }) => (
            <div key={g}>
              <p className="palette-group">{label[g]}</p>
              {rows.map((i) => { const idx = items.indexOf(i); return <button key={i.key} type="button" role="option" aria-selected={idx === sel} className="palette-item" onMouseEnter={() => setSel(idx)} onClick={i.run}><span>{i.label}</span>{i.hint && <span className="text-xs text-[var(--muted)]">{i.hint}</span>}</button>; })}
            </div>
          ))}
        </div>
        <p className="border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--muted)]">{t("searchHint")}</p>
      </div>
    </div>
  );
}

export function PaletteButton({ label }: { label: string }) {
  return <button type="button" className="btn btn-ghost" aria-label={label} onClick={() => window.dispatchEvent(new Event("ddseo:palette"))} data-testid="palette-button">{label} <kbd className="hidden text-xs text-[var(--muted)] sm:inline">Ctrl K</kbd></button>;
}
