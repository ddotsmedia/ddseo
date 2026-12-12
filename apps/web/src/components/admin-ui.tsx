"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall } from "./admin-call";
import { ActionButton } from "./admin-table";
import { InfoTip } from "./info-tip";

export { adminCall } from "./admin-call";
export { DataTable, ActionButton } from "./admin-table";
export type { Col, RowAction, BulkAction, TableLabels } from "./admin-table";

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
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>{msg.text}</p>}
    </form>
  );
}

/** One setting: toggle (boolean) or text (string). Saves on change/blur. */
export function SettingField({ k, label, value, kind, saved, tip }: { k: string; label: string; value: boolean | string; kind: "bool" | "text"; saved: string; tip?: string }) {
  const router = useRouter();
  const [v, setV] = useState(value); const [msg, setMsg] = useState<string | null>(null);
  async function save(next: boolean | string) { const r = await adminCall("/api/admin/settings", "PUT", { key: k, value: next }); setMsg(r.ok ? saved : r.error ?? "Failed"); if (r.ok) router.refresh(); }
  return kind === "bool"
    ? <label className="card flex items-center justify-between gap-3 text-sm"><span>{label}{tip && <InfoTip text={tip} />}</span><span className="flex items-center gap-2"><input type="checkbox" role="switch" checked={v as boolean} onChange={(e) => { setV(e.target.checked); void save(e.target.checked); }} />{msg && <span className="text-xs text-[var(--muted)]">{msg}</span>}</span></label>
    : <label className="card grid gap-1 text-sm"><span>{label}{tip && <InfoTip text={tip} />}</span><input className="input" value={v as string} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) void save(v); }} />{msg && <span className="text-xs text-[var(--muted)]">{msg}</span>}</label>;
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

/** "Send email" from a user page: pick a template (plain language, en/ar), adjust the text, send. The send is logged in the audit log. */
export function SendEmailForm({ userId, templates, labels }: { userId: string; templates: { id: string; en: { subject: string; body: string }; ar: { subject: string; body: string } }[]; labels: { template: string; language: string; subject: string; message: string; send: string; sent: string; names: Record<string, string> } }) {
  const router = useRouter();
  const [tpl, setTpl] = useState(templates[0]!.id);
  const [loc, setLoc] = useState<"en" | "ar">("en");
  const cur = templates.find((x) => x.id === tpl)!;
  const [subject, setSubject] = useState(cur.en.subject); const [body, setBody] = useState(cur.en.body);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const pick = (id: string, l: "en" | "ar") => { const x = templates.find((t) => t.id === id)!; setTpl(id); setLoc(l); setSubject(x[l].subject); setBody(x[l].body); };
  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const r = await adminCall(`/api/admin/users/${userId}/email`, "POST", { template: tpl, locale: loc, subject, body });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: `${labels.sent} (${r.data.status})` } : { ok: false, text: r.error ?? "Failed" });
    if (r.ok) router.refresh();
  }
  return (
    <form onSubmit={send} className="card grid max-w-2xl gap-3" data-testid="send-email">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">{labels.template}<select className="input" value={tpl} onChange={(e) => pick(e.target.value, loc)}>{templates.map((x) => <option key={x.id} value={x.id}>{labels.names[x.id] ?? x.id}</option>)}</select></label>
        <label className="grid gap-1 text-sm">{labels.language}<select className="input" value={loc} onChange={(e) => pick(tpl, e.target.value as "en" | "ar")}><option value="en">English</option><option value="ar">العربية</option></select></label>
      </div>
      <label className="grid gap-1 text-sm">{labels.subject}<input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} dir={loc === "ar" ? "rtl" : "ltr"} /></label>
      <label className="grid gap-1 text-sm">{labels.message}<textarea className="input" rows={6} value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} dir={loc === "ar" ? "rtl" : "ltr"} /></label>
      <button className="btn w-fit" disabled={busy}>{labels.send}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>{msg.text}</p>}
    </form>
  );
}
