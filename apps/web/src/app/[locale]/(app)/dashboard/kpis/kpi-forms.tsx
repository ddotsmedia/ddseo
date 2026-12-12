"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/client";
import { t2 } from "@/lib/public-content";

export function AddKpi({ org, project, locale, metrics }: { org: string; project: string; locale: string; metrics: { key: string; label: string; rate: boolean }[] }) {
  const router = useRouter();
  const [metric, setMetric] = useState(metrics[0]?.key ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const rate = metrics.find((m) => m.key === metric)?.rate;
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    const f = new FormData(e.currentTarget);
    const raw = Number(f.get("target"));
    const r = await post(`/api/projects/${project}/kpis`, org, { metric, target: rate ? raw / 100 : raw, ...(f.get("due") ? { dueDate: f.get("due") } : {}) });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: L("Target added.", "أُضيف الهدف.") }); router.refresh(); } else setMsg({ ok: false, text: r.error ?? "" });
  }
  return (
    <form onSubmit={save} className="card grid max-w-xl gap-3">
      <h3 className="font-medium">{L("Add a target", "أضف هدفًا")}</h3>
      <label className="grid gap-1 text-sm">{L("Metric", "المقياس")}<select value={metric} onChange={(e) => setMetric(e.target.value)} className="input">{metrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{rate ? L("Target (%)", "الهدف (%)") : L("Target", "الهدف")}<input name="target" type="number" min="0" max={rate ? 100 : undefined} step="any" required className="input" /></label>
        <label className="grid gap-1 text-sm">{L("Due date (optional)", "الموعد (اختياري)")}<input name="due" type="date" className="input" /></label>
      </div>
      <button disabled={busy} className="btn w-fit">{L("Add target", "أضف الهدف")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
    </form>
  );
}

export function ArchiveKpi({ org, id, label }: { org: string; id: string; label: string }) {
  const router = useRouter();
  return <button type="button" className="btn btn-ghost" onClick={async () => { await post(`/api/kpis/${id}/archive`, org); router.refresh(); }}>{label}</button>;
}
