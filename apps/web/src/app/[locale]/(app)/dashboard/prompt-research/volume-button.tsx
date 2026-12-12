"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, describeError } from "@/lib/client";

export function VolumeButton({ org, project, ar, available }: { org: string; project: string; ar: boolean; available: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function go() {
    setBusy(true); setMsg(null);
    const r = await post(`/api/projects/${project}/prompt-research/volumes`, org);
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, t: r.data.status === "ok" ? (ar ? `تم حفظ ${r.data.stored} تقديرًا.` : `Saved ${r.data.stored} estimates.`) : (ar ? "لم يعد المزوّد بيانات." : "The provider returned no data.") }); router.refresh(); }
    else setMsg({ ok: false, t: describeError(r.status, r.data) });
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn" disabled={busy || !available} onClick={go}>{ar ? "اجلب تقديرات حجم البحث بالذكاء الاصطناعي" : "Fetch AI search volume estimates"}</button>
      {!available && <span className="text-xs text-[var(--muted)]">{ar ? "غير مفعّل بعد: يحتاج حساب DataForSEO." : "Not set up yet: needs a DataForSEO account."}</span>}
      {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--muted)]" : "text-[var(--danger)]"}`}>{msg.t}</span>}
    </div>
  );
}
