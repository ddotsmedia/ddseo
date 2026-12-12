"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall } from "@/components/admin-call";
import { bi } from "@/lib/bi";

type U = { id: string; starts_on: string; name: string; kind: string; url: string | null; notes: string | null };
const KINDS = ["core", "spam", "helpful_content", "reviews", "other"];
export function UpdatesEditor({ locale, items }: { locale: string; items: U[] }) {
  const x = bi(locale), router = useRouter();
  const [f, setF] = useState({ startsOn: "", name: "", kind: "core", url: "" }), [err, setErr] = useState("");
  async function add(e: React.FormEvent) { e.preventDefault(); setErr(""); const r = await adminCall("/api/admin/search-updates", "POST", { ...f, url: f.url || null }); if (r.ok) { setF({ startsOn: "", name: "", kind: "core", url: "" }); router.refresh(); } else setErr(r.error ?? ""); }
  return (
    <div className="grid gap-4" data-testid="updates-editor">
      <form onSubmit={add} className="card grid max-w-3xl gap-2 sm:grid-cols-2">
        <input type="date" required className="input" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} aria-label={x("Start date", "تاريخ البدء")} />
        <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label={x("Type", "النوع")}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <input required className="input sm:col-span-2" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={x("Name, for example December 2026 core update", "الاسم، مثل تحديث ديسمبر 2026 الأساسي")} maxLength={120} />
        <input dir="ltr" className="input sm:col-span-2" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://status.search.google.com/…" />
        <button className="btn w-fit">{x("Add update", "أضف تحديثًا")}</button>{err && <p role="alert" className="text-sm text-[var(--danger)] sm:col-span-2">{err}</p>}
      </form>
      <div className="card overflow-x-auto p-0"><table className="w-full text-start text-sm" data-no-csv><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{x("Date", "التاريخ")}</th><th className="p-3 text-start">{x("Name", "الاسم")}</th><th className="p-3 text-start">{x("Type", "النوع")}</th><th className="p-3" /></tr></thead>
        <tbody>{items.map((u) => <tr key={u.id} className="border-b border-[var(--border)]"><td className="p-3 tabular-nums">{u.starts_on}</td><td className="p-3">{u.url ? <a className="underline" href={u.url} target="_blank" rel="noreferrer">{u.name}</a> : u.name}</td><td className="p-3">{u.kind}</td><td className="p-3"><button type="button" className="btn btn-ghost" onClick={async () => { if (window.confirm(x("Delete this update?", "حذف هذا التحديث؟"))) { await adminCall(`/api/admin/search-updates/${u.id}`, "DELETE"); router.refresh(); } }}>{x("Delete", "حذف")}</button></td></tr>)}</tbody></table></div>
    </div>
  );
}
