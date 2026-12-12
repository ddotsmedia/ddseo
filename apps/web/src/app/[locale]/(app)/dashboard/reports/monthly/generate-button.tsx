"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, describeError } from "@/lib/client";

export function GenerateButton({ org, project, month, ar }: { org: string; project: string; month: string; ar: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    const r = await post(`/api/projects/${project}/monthly-report`, org, { month });
    setBusy(false);
    if (r.ok) router.refresh(); else setErr(describeError(r.status, r.data));
  }
  return (
    <span className="inline-flex items-center gap-2 print:hidden">
      <button className="btn" disabled={busy} onClick={go}>{ar ? "إنشاء / تحديث التقرير" : "Generate / refresh report"}</button>
      <button className="btn btn-ghost" onClick={() => window.print()}>{ar ? "طباعة / PDF" : "Print / save as PDF"}</button>
      {err && <span role="alert" className="text-sm text-[var(--danger)]">{err}</span>}
    </span>
  );
}
