"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminCall } from "./admin-call";
import { toast } from "./toast";

export type Col = { key: string; label: string; type?: "text" | "date" | "datetime" | "bool" | "num" | "usd" | "badge" | "mono" | "json"; href?: string; sortable?: boolean };
/**
 * A one-click row action. `confirm` opens a confirmation dialog and is used for destructive actions only (danger).
 * `undo` delays the call by 10 seconds and shows an Undo button, for safe-but-hard-to-reverse actions such as approving a licence.
 */
export type RowAction = { label: string; path: string; method?: "POST" | "PUT" | "DELETE"; body?: Record<string, unknown>; confirm?: string; prompt?: string; promptKey?: string; danger?: boolean; undo?: boolean; when?: { field: string; eq?: unknown; ne?: unknown; truthy?: boolean } };
export type BulkAction = { label: string; path: string; method?: "POST"; body?: Record<string, unknown>; ids?: string; danger?: boolean; confirm?: string; when?: { field: string; eq?: unknown; ne?: unknown } };
export type TableLabels = { search: string; prev: string; next: string; page: string; empty: string; yes: string; no: string; cancel?: string; ok?: string; undo?: string; undoIn?: string; selected?: string; selectAll?: string; selectRow?: string; saveFilter?: string; filterName?: string; savedFilters?: string; done?: string };

const L = (l: TableLabels) => ({ cancel: l.cancel ?? "Cancel", ok: l.ok ?? "OK", undo: l.undo ?? "Undo", undoIn: l.undoIn ?? "Done in", selected: l.selected ?? "selected", selectAll: l.selectAll ?? "Select all on this page", selectRow: l.selectRow ?? "Select row", saveFilter: l.saveFilter ?? "Save this search", filterName: l.filterName ?? "Name for this search", savedFilters: l.savedFilters ?? "Saved searches", done: l.done ?? "Done" });
const fill = (tpl: string, row: Record<string, unknown>) => tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(row[k] ?? "")));
const get = (row: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), row);
const when = (w: { field: string; eq?: unknown; ne?: unknown; truthy?: boolean } | undefined, row: Record<string, unknown>) => !w || ("eq" in w ? get(row, w.field) === w.eq : "ne" in w ? get(row, w.field) !== w.ne : w.truthy ? !!get(row, w.field) : true);

function Cell({ col, row, labels }: { col: Col; row: Record<string, unknown>; labels: TableLabels }) {
  const v = get(row, col.key);
  let out: React.ReactNode;
  if (v === null || v === undefined || v === "") out = <span className="text-[var(--muted)]">—</span>;
  else switch (col.type) {
    case "date": out = new Date(String(v)).toISOString().slice(0, 10); break;
    case "datetime": out = new Date(String(v)).toISOString().slice(0, 16).replace("T", " "); break;
    case "bool": out = v ? labels.yes : labels.no; break;
    case "num": out = Number(v).toLocaleString("en-US"); break;
    case "usd": out = `$${Number(v).toFixed(2)}`; break;
    case "mono": out = <span className="font-mono text-xs">{String(v)}</span>; break;
    case "json": out = <code className="block max-w-xs truncate text-xs" title={JSON.stringify(v)}>{JSON.stringify(v)}</code>; break;
    case "badge": out = <span className="inline-block whitespace-nowrap rounded-full bg-[var(--background)] px-2 py-0.5 text-xs font-medium text-[var(--muted)]">{String(v)}</span>; break;
    default: out = String(v);
  }
  return col.href && v !== null && v !== undefined && v !== "" ? <Link className="text-[var(--accent)] underline-offset-2 hover:underline" href={fill(col.href, row)}>{out}</Link> : <>{out}</>;
}

/** Modal dialog (native <dialog>): used for the plain-language confirmation of destructive actions and for typed reasons. */
export function Dialog({ title, text, input, okLabel, cancelLabel, danger, onOk, onCancel }: { title: string; text?: string; input?: { label: string; required?: boolean }; okLabel: string; cancelLabel: string; danger?: boolean; onOk: (value: string) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [v, setV] = useState("");
  useEffect(() => { const d = ref.current; if (d && !d.open) { try { d.showModal(); } catch { d.setAttribute("open", ""); } } }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onCancel(); }} className="m-auto w-[min(28rem,92vw)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--ink)] backdrop:bg-black/40" aria-labelledby="adm-dlg-h" data-testid="admin-dialog">
      <h2 id="adm-dlg-h" className="text-lg font-semibold">{title}</h2>
      {text && <p className="mt-2 text-sm text-[var(--muted)]">{text}</p>}
      {input && <label className="mt-3 grid gap-1 text-sm">{input.label}<textarea className="input" rows={3} value={v} onChange={(e) => setV(e.target.value)} maxLength={500} autoFocus /></label>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={`btn ${danger ? "!bg-[var(--danger)]" : ""}`} disabled={!!input?.required && !v.trim()} onClick={() => onOk(v.trim())}>{okLabel}</button>
      </div>
    </dialog>
  );
}

export function ActionButton({ a, row, labels }: { a: RowAction; row: Record<string, unknown>; labels?: TableLabels }) {
  const router = useRouter();
  const l = L(labels ?? ({} as TableLabels));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [dlg, setDlg] = useState<"confirm" | "prompt" | null>(null);
  const [left, setLeft] = useState<number | null>(null);        // seconds left before an undoable action runs
  const pending = useRef<{ timer: ReturnType<typeof setInterval>; body: Record<string, unknown> } | null>(null);

  async function exec(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await adminCall(fill(a.path, row), a.method ?? "POST", body);
    setBusy(false);
    if (!r.ok) { setMsg(r.error ?? "Failed"); toast(r.error ?? "Failed", "error"); return; }
    if (r.data?.key) setMsg(`Key (shown once): ${r.data.key}`); else toast(`${a.label}: ${l.done}`);
    router.refresh();
  }
  function start(body: Record<string, unknown>) {
    if (!a.undo) { void exec(body); return; }
    let n = 10; setLeft(n);
    const timer = setInterval(() => { n -= 1; setLeft(n); if (n <= 0) { clearInterval(timer); pending.current = null; setLeft(null); void exec(body); } }, 1000);
    pending.current = { timer, body };
  }
  // Leaving the page while an undo countdown runs commits the action (the person chose it and did not undo it).
  useEffect(() => () => { const p = pending.current; if (p) { clearInterval(p.timer); pending.current = null; void adminCall(fill(a.path, row), a.method ?? "POST", p.body); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function undo() { const p = pending.current; if (p) { clearInterval(p.timer); pending.current = null; } setLeft(null); toast(`${a.label}: ${l.undo}`); }
  function click() {
    const body = { ...(a.body ?? {}) };
    if (a.prompt) setDlg("prompt"); else if (a.danger && a.confirm) setDlg("confirm"); else start(body);
  }
  return (
    <span className="inline-flex flex-col items-start">
      {left === null
        ? <button type="button" disabled={busy} onClick={click} className={`btn btn-ghost !px-2 !py-1 text-xs ${a.danger ? "text-[var(--danger)]" : ""}`}>{a.label}</button>
        : <span className="inline-flex items-center gap-2 text-xs" role="status"><span>{a.label} · {l.undoIn} {left}s</span><button type="button" className="btn btn-ghost !px-2 !py-1 text-xs" onClick={undo}>{l.undo}</button></span>}
      {msg && <span role="alert" className="mt-0.5 max-w-[16rem] break-words text-xs text-[var(--danger)]">{msg}</span>}
      {dlg === "confirm" && <Dialog title={a.label} text={a.confirm} danger={a.danger} okLabel={a.label} cancelLabel={l.cancel} onCancel={() => setDlg(null)} onOk={() => { setDlg(null); start({ ...(a.body ?? {}) }); }} />}
      {dlg === "prompt" && <Dialog title={a.label} input={{ label: a.prompt!, required: true }} danger={a.danger} okLabel={a.label} cancelLabel={l.cancel} onCancel={() => setDlg(null)} onOk={(t) => { setDlg(null); start({ ...(a.body ?? {}), [a.promptKey ?? "reason"]: t }); }} />}
    </span>
  );
}

type Saved = { name: string; q: string };
const readSaved = (k: string): Saved[] => { try { const v = JSON.parse(localStorage.getItem(`ddseo_admin_filters:${k}`) ?? "[]"); return Array.isArray(v) ? v.filter((x) => x && typeof x.name === "string" && typeof x.q === "string") : []; } catch { return []; } };
const writeSaved = (k: string, v: Saved[]) => { try { localStorage.setItem(`ddseo_admin_filters:${k}`, JSON.stringify(v.slice(0, 12))); } catch { /* storage unavailable: filters just are not remembered */ } };

/**
 * Responsive table: a normal table on desktop, one card per row on a phone. Client-side search, sort and pagination over the rows the server sent (max 500).
 * Optional checkboxes with bulk actions (`bulk`), and saved searches kept in this browser (`filterKey`).
 */
export function DataTable({ cols, rows, actions = [], labels, pageSize = 20, searchable = true, bulk = [], rowKey = "id", filterKey }: { cols: Col[]; rows: Record<string, unknown>[]; actions?: RowAction[]; labels: TableLabels; pageSize?: number; searchable?: boolean; bulk?: BulkAction[]; rowKey?: string; filterKey?: string }) {
  const router = useRouter();
  const l = L(labels);
  const [q, setQ] = useState(""); const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null); const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Saved[]>([]);
  const [dlg, setDlg] = useState<null | { kind: "bulk"; b: BulkAction } | { kind: "name" }>(null);
  const [bmsg, setBmsg] = useState<string | null>(null);
  useEffect(() => { if (filterKey) setSaved(readSaved(filterKey)); }, [filterKey]);
  const view = useMemo(() => {
    const s = q.trim().toLowerCase();
    let r = s ? rows.filter((row) => cols.some((c) => String(get(row, c.key) ?? "").toLowerCase().includes(s))) : rows;
    if (sort) r = [...r].sort((a, b) => { const x = get(a, sort.key), y = get(b, sort.key); const n = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? "")); return n * sort.dir; });
    return r;
  }, [rows, q, sort, cols]);
  const pages = Math.max(1, Math.ceil(view.length / pageSize)), cur = Math.min(page, pages - 1);
  const slice = view.slice(cur * pageSize, cur * pageSize + pageSize);
  const idOf = (row: Record<string, unknown>) => String(row[rowKey] ?? "");
  const selectable = bulk.length > 0;
  const chosen = rows.filter((r) => sel.has(idOf(r)));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOnPage = slice.length > 0 && slice.every((r) => sel.has(idOf(r)));

  async function runBulk(b: BulkAction) {
    const ids = chosen.filter((r) => when(b.when, r)).map(idOf);
    if (!ids.length) { setBmsg(l.done + ": 0"); return; }
    setBmsg(null);
    const r = await adminCall(b.path, b.method ?? "POST", { ...(b.body ?? {}), [b.ids ?? "ids"]: ids });
    if (!r.ok) { setBmsg(r.error ?? "Failed"); toast(r.error ?? "Failed", "error"); return; }
    toast(`${b.label}: ${r.data?.done ?? ids.length}/${ids.length}`);
    setSel(new Set()); router.refresh();
  }
  const rowActions = (row: Record<string, unknown>) => actions.filter((a) => when(a.when, row)).map((a) => <ActionButton key={a.label + a.path} a={a} row={row} labels={labels} />);
  const header = (c: Col) => c.sortable === false ? c.label : <button type="button" className="font-medium hover:underline" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: 1 }))}>{c.label}{sort?.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button>;
  return (
    <div className="grid gap-2">
      {(searchable || filterKey) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchable && <input aria-label={labels.search} placeholder={labels.search} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} className="input w-full max-w-sm" />}
          {filterKey && q.trim() && <button type="button" className="btn btn-ghost !px-2 !py-1 text-xs" onClick={() => setDlg({ kind: "name" })}>{l.saveFilter}</button>}
          {filterKey && saved.length > 0 && (
            <span className="flex flex-wrap items-center gap-1 text-xs" aria-label={l.savedFilters}>
              {saved.map((f) => (
                <span key={f.name} className="inline-flex items-center overflow-hidden rounded-full border border-[var(--border)]">
                  <button type="button" className="px-2 py-1 hover:bg-[var(--accent-tint)]" onClick={() => { setQ(f.q); setPage(0); }}>{f.name}</button>
                  <button type="button" aria-label={`${f.name} ×`} className="px-1.5 py-1 text-[var(--muted)] hover:text-[var(--danger)]" onClick={() => { const n = saved.filter((x) => x.name !== f.name); setSaved(n); writeSaved(filterKey, n); }}>×</button>
                </span>
              ))}
            </span>
          )}
        </div>
      )}
      {selectable && sel.size > 0 && (
        <div className="card flex flex-wrap items-center gap-2 !py-2 text-sm" role="region" aria-label={l.selected}>
          <span className="font-medium">{sel.size} {l.selected}</span>
          {bulk.map((b) => <button key={b.label} type="button" className={`btn btn-ghost !px-2 !py-1 text-xs ${b.danger ? "text-[var(--danger)]" : ""}`} onClick={() => (b.danger && b.confirm ? setDlg({ kind: "bulk", b }) : void runBulk(b))}>{b.label}</button>)}
          <button type="button" className="btn btn-ghost !px-2 !py-1 text-xs" onClick={() => setSel(new Set())}>{l.cancel}</button>
          {bmsg && <span role="alert" className="text-xs text-[var(--danger)]">{bmsg}</span>}
        </div>
      )}
      {/* desktop: table */}
      <div className="card hidden overflow-x-auto p-0 md:block">
        <table className="w-full min-w-[32rem] text-start text-sm">
          <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]">
            {selectable && <th className="w-8 p-3"><input type="checkbox" aria-label={l.selectAll} checked={allOnPage} onChange={(e) => setSel((s) => { const n = new Set(s); for (const r of slice) { if (e.target.checked) n.add(idOf(r)); else n.delete(idOf(r)); } return n; })} /></th>}
            {cols.map((c) => <th key={c.key} className="p-3 text-start font-medium" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>{header(c)}</th>)}
            {actions.length > 0 && <th className="p-3" />}
          </tr></thead>
          <tbody>
            {slice.map((row, i) => (
              <tr key={String(row[rowKey] ?? row.orgId ?? row.org_id ?? row.email ?? i)} className="border-b border-[var(--border)] align-top last:border-0">
                {selectable && <td className="p-3"><input type="checkbox" aria-label={l.selectRow} checked={sel.has(idOf(row))} onChange={() => toggle(idOf(row))} /></td>}
                {cols.map((c) => <td key={c.key} className="max-w-[22rem] break-words p-3"><Cell col={c} row={row} labels={labels} /></td>)}
                {actions.length > 0 && <td className="p-3"><span className="flex flex-wrap gap-1">{rowActions(row)}</span></td>}
              </tr>
            ))}
            {slice.length === 0 && <tr><td className="p-6 text-center text-[var(--muted)]" colSpan={cols.length + (actions.length ? 1 : 0) + (selectable ? 1 : 0)}>{labels.empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {/* phone: one card per row */}
      <ul className="grid gap-2 md:hidden" data-testid="admin-cards">
        {slice.map((row, i) => (
          <li key={String(row[rowKey] ?? row.orgId ?? row.org_id ?? row.email ?? i)} className="card grid gap-1 text-sm">
            {selectable && <label className="flex items-center gap-2 text-xs text-[var(--muted)]"><input type="checkbox" checked={sel.has(idOf(row))} onChange={() => toggle(idOf(row))} />{l.selectRow}</label>}
            {cols.map((c, ci) => <div key={c.key} className={ci === 0 ? "font-medium" : "flex justify-between gap-3"}>{ci > 0 && <span className="text-[var(--muted)]">{c.label}</span>}<span className="min-w-0 break-words text-end">{ci === 0 ? <Cell col={c} row={row} labels={labels} /> : <Cell col={c} row={row} labels={labels} />}</span></div>)}
            {actions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{rowActions(row)}</div>}
          </li>
        ))}
        {slice.length === 0 && <li className="card p-6 text-center text-sm text-[var(--muted)]">{labels.empty}</li>}
      </ul>
      {pages > 1 && <div className="flex items-center gap-2 text-sm"><button type="button" className="btn btn-ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>{labels.prev}</button><span>{labels.page} {cur + 1} / {pages}</span><button type="button" className="btn btn-ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>{labels.next}</button></div>}
      {dlg?.kind === "bulk" && <Dialog title={dlg.b.label} text={dlg.b.confirm} danger okLabel={dlg.b.label} cancelLabel={l.cancel} onCancel={() => setDlg(null)} onOk={() => { const b = dlg.b; setDlg(null); void runBulk(b); }} />}
      {dlg?.kind === "name" && filterKey && <Dialog title={l.saveFilter} input={{ label: l.filterName, required: true }} okLabel={l.ok} cancelLabel={l.cancel} onCancel={() => setDlg(null)} onOk={(name) => { const n = [...saved.filter((x) => x.name !== name), { name: name.slice(0, 40), q }]; setSaved(n); writeSaved(filterKey, n); setDlg(null); }} />}
    </div>
  );
}
