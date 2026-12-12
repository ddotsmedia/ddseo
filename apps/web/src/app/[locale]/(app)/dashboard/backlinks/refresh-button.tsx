"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, describeError } from "@/lib/client";

export function RefreshButton({ org, project, ar, available }: { org: string; project: string; ar: boolean; available: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() { setBusy(true); setErr(null); const r = await post(`/api/projects/${project}/backlinks/refresh`, org); setBusy(false); if (r.ok) router.refresh(); else setErr(describeError(r.status, r.data)); }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn" disabled={busy || !available} onClick={go}>{ar ? "حدّث الروابط الخلفية" : "Refresh backlinks"}</button>
      {!available && <span className="text-xs text-[var(--muted)]">{ar ? "غير مفعّل بعد: يحتاج حساب DataForSEO." : "Not set up yet: needs a DataForSEO account."}</span>}
      {err && <span role="alert" className="text-sm text-[var(--danger)]">{err}</span>}
    </div>
  );
}
