"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/** Browser-side admin call. Always same-origin (/api proxy) so the session cookie travels; returns the API's own message on failure. */
export async function adminCall(path: string, method: string, body?: unknown): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => undefined);
    if (res.ok) return { ok: true, data };
    const m = data?.message;
    return { ok: false, data, error: Array.isArray(m) ? m.join("; ") : typeof m === "string" ? m : `Error ${res.status}` };
  } catch { return { ok: false, error: "Could not reach the server. Try again shortly." }; }
}

export type Col = { key: string; label: string; type?: "text" | "date" | "datetime" | "bool" | "num" | "usd" | "badge" | "mono" | "json"; href?: string; sortable?: boolean };
export type RowAction = { label: string; path: string; method?: "POST" | "PUT" | "DELETE"; body?: Record<string, unknown>; confirm?: string; prompt?: string; promptKey?: string; danger?: boolean; when?: { field: string; eq?: unknown; ne?: unknown; truthy?: boolean } };
export type TableLabels = { search: string; prev: string; next: string; page: string; empty: string; yes: string; no: string };

const fill = (tpl: string, row: Record<string, unknown>) => tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(row[k] ?? "")));
const get = (row: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), row);
const when = (a: RowAction, row: Record<string, unknown>) => !a.when || ("eq" in a.when ? get(row, a.when.field) === a.when.eq : "ne" in a.when ? get(row, a.when.field) !== a.when.ne : a.when.truthy ? !!get(row, a.when.field) : true);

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
    case "badge": out = <span className="inline-block whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{String(v)}</span>; break;
    default: out = String(v);
  }
  return col.href && v !== null && v !== undefined && v !== "" ? <Link className="text-[var(--accent)] underline-offset-2 hover:underline" href={fill(col.href, row)}>{out}</Link> : <>{out}</>;
}

export function ActionButton({ a, row }: { a: RowAction; row: Record<string, unknown> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function run() {
    if (a.confirm && !window.confirm(a.confirm)) return;
    let body: Record<string, unknown> = { ...(a.body ?? {}) };
    if (a.prompt) { const t = window.prompt(a.prompt); if (!t) return; body = { ...body, [a.promptKey ?? "reason"]: t }; }
    setBusy(true); setMsg(null);
    const r = await adminCall(fill(a.path, row), a.method ?? "POST", body);
    setBusy(false);
    if (!r.ok) setMsg(r.error ?? "Failed"); else { if (r.data?.key) setMsg(`Key (shown once): ${r.data.key}`); router.refresh(); }
  }
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={busy} onClick={run} className={`btn btn-ghost !px-2 !py-1 text-xs ${a.danger ? "text-red-700" : ""}`}>{a.label}</button>
      {msg && <span role="alert" className="mt-0.5 max-w-[16rem] break-words text-xs text-red-700">{msg}</span>}
    </span>
  );
}

/** Responsive table: client-side search, sort and pagination over the rows the server sent (max 500). */
export function DataTable({ cols, rows, actions = [], labels, pageSize = 20, searchable = true }: { cols: Col[]; rows: Record<string, unknown>[]; actions?: RowAction[]; labels: TableLabels; pageSize?: number; searchable?: boolean }) {
  const [q, setQ] = useState(""); const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null); const [page, setPage] = useState(0);
  const view = useMemo(() => {
    const s = q.trim().toLowerCase();
    let r = s ? rows.filter((row) => cols.some((c) => String(get(row, c.key) ?? "").toLowerCase().includes(s))) : rows;
    if (sort) r = [...r].sort((a, b) => { const x = get(a, sort.key), y = get(b, sort.key); const n = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? "")); return n * sort.dir; });
    return r;
  }, [rows, q, sort, cols]);
  const pages = Math.max(1, Math.ceil(view.length / pageSize)), cur = Math.min(page, pages - 1);
  const slice = view.slice(cur * pageSize, cur * pageSize + pageSize);
  return (
    <div className="grid gap-2">
      {searchable && <input aria-label={labels.search} placeholder={labels.search} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} className="input w-full max-w-sm" />}
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[32rem] text-start text-sm">
          <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]">
            {cols.map((c) => <th key={c.key} className="p-3 text-start font-medium" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
              {c.sortable === false ? c.label : <button type="button" className="font-medium hover:underline" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: 1 }))}>{c.label}{sort?.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button>}
            </th>)}
            {actions.length > 0 && <th className="p-3" />}
          </tr></thead>
          <tbody>
            {slice.map((row, i) => (
              <tr key={String(row.id ?? row.orgId ?? row.org_id ?? row.email ?? i)} className="border-b border-[var(--border)] align-top last:border-0">
                {cols.map((c) => <td key={c.key} className="max-w-[22rem] break-words p-3"><Cell col={c} row={row} labels={labels} /></td>)}
                {actions.length > 0 && <td className="p-3"><span className="flex flex-wrap gap-1">{actions.filter((a) => when(a, row)).map((a) => <ActionButton key={a.label + a.path} a={a} row={row} />)}</span></td>}
              </tr>
            ))}
            {slice.length === 0 && <tr><td className="p-6 text-center text-[var(--muted)]" colSpan={cols.length + (actions.length ? 1 : 0)}>{labels.empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className="flex items-center gap-2 text-sm"><button type="button" className="btn btn-ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>{labels.prev}</button><span>{labels.page} {cur + 1} / {pages}</span><button type="button" className="btn btn-ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>{labels.next}</button></div>}
    </div>
  );
}

/** A single button for page-level actions (no row). */
export function PageAction({ label, path, method = "POST", body, confirm, danger }: { label: string; path: string; method?: "POST" | "PUT" | "DELETE"; body?: Record<string, unknown>; confirm?: string; danger?: boolean }) {
  return <ActionButton a={{ label, path, method, body, confirm, danger }} row={{}} />;
}

/** Generic form: fields post as JSON to `path`; result message shown inline. */
export function AdminForm({ path, method = "POST", fields, submit, okText, reload = true }: { path: string; method?: "POST" | "PUT"; fields: { name: string; label: string; type?: "text" | "number" | "email"; placeholder?: string; defaultValue?: string | number | null }[]; submit: string; okText: string; reload?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true);
    const f = new FormData(e.currentTarget); const body: Record<string, unknown> = {};
    for (const fl of fields) { const v = String(f.get(fl.name) ?? "").trim(); if (v !== "") body[fl.name] = fl.type === "number" ? Number(v) : v; }
    const r = await adminCall(path, method, body); setBusy(false);
    setMsg(r.ok ? { ok: true, text: r.data?.key ? `${okText} Key (shown once): ${r.data.key}` : okText } : { ok: false, text: r.error ?? "Failed" });
    if (r.ok && reload) router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="card grid max-w-2xl gap-3">
      <div className="grid gap-3 sm:grid-cols-2">{fields.map((fl) => <label key={fl.name} className="grid gap-1 text-sm">{fl.label}<input name={fl.name} type={fl.type ?? "text"} placeholder={fl.placeholder} defaultValue={fl.defaultValue ?? undefined} className="input" /></label>)}</div>
      <button className="btn w-fit" disabled={busy}>{submit}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}

/** One setting: toggle (boolean) or text (string). Saves on change/blur. */
export function SettingField({ k, label, value, kind, saved }: { k: string; label: string; value: boolean | string; kind: "bool" | "text"; saved: string }) {
  const router = useRouter();
  const [v, setV] = useState(value); const [msg, setMsg] = useState<string | null>(null);
  async function save(next: boolean | string) { const r = await adminCall("/api/admin/settings", "PUT", { key: k, value: next }); setMsg(r.ok ? saved : r.error ?? "Failed"); if (r.ok) router.refresh(); }
  return kind === "bool"
    ? <label className="card flex items-center justify-between gap-3 text-sm"><span>{label}</span><span className="flex items-center gap-2"><input type="checkbox" role="switch" checked={v as boolean} onChange={(e) => { setV(e.target.checked); void save(e.target.checked); }} />{msg && <span className="text-xs text-[var(--muted)]">{msg}</span>}</span></label>
    : <label className="card grid gap-1 text-sm">{label}<input className="input" value={v as string} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) void save(v); }} />{msg && <span className="text-xs text-[var(--muted)]">{msg}</span>}</label>;
}

export function ProviderControls({ id, enabled, capUsd, labels }: { id: string; enabled: boolean; capUsd: number | null; labels: { on: string; off: string; cap: string; save: string; saved: string } }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  async function put(body: unknown) { const r = await adminCall(`/api/admin/providers/${id}`, "PUT", body); setMsg(r.ok ? labels.saved : r.error ?? "Failed"); if (r.ok) router.refresh(); }
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("cap") ?? "").trim(); void put({ capUsd: v === "" ? null : Number(v) }); }}>
      <button type="button" className={`btn ${enabled ? "btn-ghost" : ""}`} onClick={() => put({ enabled: !enabled })}>{enabled ? labels.off : labels.on}</button>
      <label className="grid gap-0.5 text-xs">{labels.cap}<input name="cap" type="number" min="0" step="0.01" defaultValue={capUsd ?? ""} className="input w-28" /></label>
      <button className="btn btn-ghost">{labels.save}</button>
      {msg && <span className="text-xs text-[var(--muted)]">{msg}</span>}
    </form>
  );
}

export function LimitsForm({ orgId, limits, overrides, labels }: { orgId: string; limits: Record<string, number>; overrides: Record<string, number> | null; labels: { save: string; saved: string; reset: string; hint: string; names: Record<string, string> } }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  async function put(body: Record<string, unknown>) { const r = await adminCall(`/api/admin/workspaces/${orgId}/limits`, "PUT", body); setMsg(r.ok ? labels.saved : r.error ?? "Failed"); if (r.ok) router.refresh(); }
  return (
    <form className="card grid gap-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const b: Record<string, unknown> = {}; for (const k of Object.keys(labels.names)) { const v = String(f.get(k) ?? "").trim(); if (v !== "" && Number(v) !== limits[k]) b[k] = Number(v); } void put({ ...(overrides ?? {}), ...b }); }}>
      <p className="text-xs text-[var(--muted)]">{labels.hint}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(labels.names).map(([k, n]) => <label key={k} className="grid gap-1 text-sm">{n}{overrides?.[k] !== undefined ? " *" : ""}<input name={k} type="number" min="0" defaultValue={limits[k]} className="input" /></label>)}</div>
      <div className="flex gap-2"><button className="btn">{labels.save}</button><button type="button" className="btn btn-ghost" onClick={() => put({})}>{labels.reset}</button>{msg && <span className="self-center text-sm text-[var(--muted)]">{msg}</span>}</div>
    </form>
  );
}
