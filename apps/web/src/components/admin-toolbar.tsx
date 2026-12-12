"use client";
import { lp } from "@/lib/paths";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall } from "./admin-call";
import { toast } from "./toast";

type Result = { type: string; id: string; title: string; subtitle?: string; href: string; actions?: { label: string; path: string; method?: string; body?: Record<string, unknown> }[] };
type Note = { id: string; kind: string; title: string; at: string };
type Strings = { search: string; searchHint: string; placeholder: string; none: string; bell: string; nothingNew: string; markRead: string; kinds: Record<string, string>; types: Record<string, string>; done: string };
const SEEN = "ddseo_admin_seen";
const readSeen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SEEN) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };

/** Admin top bar: global search (Ctrl/Cmd+K) across users, workspaces, projects, licences and requests with quick actions, and a notification bell. */
export function AdminToolbar({ locale, s }: { locale: string; s: Strings }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Result[]>([]);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<{ total: number; items: Note[] } | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [bell, setBell] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      else if (e.key === "Escape") { setOpen(false); setBell(false); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => { if (open) { setQ(""); setHits([]); setSel(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => {
    if (!open || q.trim().length < 2) { setHits([]); return; }
    let live = true;
    const id = setTimeout(async () => { const r = await adminCall(`/api/admin/search?q=${encodeURIComponent(q.trim())}`, "GET"); if (live && r.ok) { setHits(r.data.results ?? []); setSel(0); } }, 200);
    return () => { live = false; clearTimeout(id); };
  }, [q, open]);
  useEffect(() => {
    setSeen(readSeen());
    let live = true;
    const load = async () => { const r = await adminCall("/api/admin/notifications", "GET"); if (live && r.ok) setNotes({ total: r.data.total, items: r.data.items }); };
    void load(); const t = setInterval(load, 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const go = (href: string) => { setOpen(false); router.push(href.startsWith("/admin") ? `${lp(locale)}${href}` : href); };
  async function quick(a: NonNullable<Result["actions"]>[number]) {
    if (!a.path.startsWith("/api/")) { go(a.path); return; }
    setBusy(true);
    const r = await adminCall(a.path, a.method ?? "POST", a.body ?? {});
    setBusy(false);
    if (r.ok) { toast(`${a.label}: ${s.done}`); setOpen(false); router.refresh(); } else toast(r.error ?? "Failed", "error");
  }
  const unseen = notes ? notes.items.filter((i) => !seen.includes(i.id)).length : 0;
  const markRead = () => { const all = [...new Set([...seen, ...(notes?.items.map((i) => i.id) ?? [])])].slice(-200); setSeen(all); try { localStorage.setItem(SEEN, JSON.stringify(all)); } catch { /* not remembered */ } };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((x) => Math.min(hits.length - 1, x + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((x) => Math.max(0, x - 1)); }
    else if (e.key === "Enter" && hits[sel]) { e.preventDefault(); go(hits[sel]!.href); }
  };
  return (
    <div className="mb-3 flex flex-wrap items-center justify-end gap-2" data-testid="admin-toolbar">
      <button type="button" className="btn btn-ghost !min-h-9 text-sm" onClick={() => setOpen(true)} aria-label={s.search}>🔍 {s.search} <kbd className="ms-2 hidden rounded border border-[var(--border)] px-1 text-xs sm:inline">Ctrl K</kbd></button>
      <div className="relative">
        <button type="button" className="btn btn-ghost !min-h-9 text-sm" aria-label={s.bell} aria-expanded={bell} onClick={() => setBell((b) => !b)}>
          🔔{unseen > 0 && <span className="rounded-full bg-[var(--danger)] px-1.5 text-xs text-white" data-testid="bell-count">{unseen}</span>}
        </button>
        {bell && (
          <div className="absolute end-0 z-30 mt-1 w-72 max-w-[90vw] rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow" role="region" aria-label={s.bell}>
            {!notes || notes.items.length === 0 ? <p className="p-2 text-sm text-[var(--muted)]">{s.nothingNew}</p> : (
              <ul className="grid gap-1 text-sm">{notes.items.map((i) => (
                <li key={i.id}><button type="button" className={`w-full rounded px-2 py-1.5 text-start hover:bg-[var(--accent-tint)] ${seen.includes(i.id) ? "text-[var(--muted)]" : "font-medium"}`} onClick={() => { setBell(false); go("/admin"); }}><span className="block text-xs text-[var(--muted)]">{s.kinds[i.kind] ?? i.kind}</span>{i.title}</button></li>
              ))}</ul>
            )}
            {notes && notes.items.length > 0 && <button type="button" className="mt-1 w-full rounded px-2 py-1 text-start text-xs underline" onClick={markRead}>{s.markRead}</button>}
          </div>
        )}
      </div>
      {open && (
        <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }} data-testid="admin-palette">
          <div className="palette" role="dialog" aria-modal="true" aria-label={s.search} onKeyDown={onKey}>
            <input ref={input} className="palette-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={s.placeholder} aria-label={s.placeholder} />
            <ul className="palette-list" role="listbox">
              {q.trim().length < 2 && <li className="p-3 text-sm text-[var(--muted)]">{s.searchHint}</li>}
              {q.trim().length >= 2 && hits.length === 0 && <li className="p-3 text-sm text-[var(--muted)]">{s.none}</li>}
              {hits.map((h, i) => (
                <li key={`${h.type}:${h.id}`} role="option" aria-selected={i === sel} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${i === sel ? "bg-[var(--accent-tint)]" : ""}`}>
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => go(h.href)}><span className="block truncate text-sm font-medium">{h.title}</span><span className="block truncate text-xs text-[var(--muted)]">{s.types[h.type] ?? h.type}{h.subtitle ? ` · ${h.subtitle}` : ""}</span></button>
                  {h.actions?.map((a) => <button key={a.label} type="button" disabled={busy} className="btn btn-ghost !px-2 !py-1 text-xs" onClick={() => quick(a)}>{a.label}</button>)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
