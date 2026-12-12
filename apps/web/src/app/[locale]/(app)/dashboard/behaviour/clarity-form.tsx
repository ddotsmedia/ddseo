"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, describeError } from "@/lib/client";

export function ClarityForm({ org, project, connectorId, ar }: { org: string; project: string; connectorId?: string; ar: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function connect(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const token = String(new FormData(e.currentTarget).get("token") ?? "");
    const r = await post(`/api/projects/${project}/connectors/clarity`, org, { token });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: ar ? "تم الربط. اضغط «جلب البيانات»." : "Connected. Now click “Fetch data”." }); router.refresh(); }
    else setMsg({ ok: false, text: describeError(r.status, r.data) });
  }
  async function collect() {
    if (!connectorId) return;
    setBusy(true); setMsg(null);
    const r = await post(`/api/connectors/${connectorId}/collect`, org);
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: ar ? "جارٍ الجلب. حدّث الصفحة بعد دقيقة." : "Fetching. Refresh this page in a minute." } : { ok: false, text: describeError(r.status, r.data) });
  }
  return (
    <div className="card grid gap-3">
      {!connectorId ? (
        <form onSubmit={connect} className="grid gap-2">
          <label className="text-sm" htmlFor="clarity-token">{ar ? "رمز Clarity API (من الإعدادات ← تصدير البيانات)" : "Clarity API token (Clarity → Settings → Data export)"}</label>
          <input id="clarity-token" name="token" type="password" autoComplete="off" className="input" required minLength={16} />
          <button className="btn w-fit" disabled={busy}>{ar ? "ربط Clarity" : "Connect Clarity"}</button>
        </form>
      ) : <button className="btn w-fit" disabled={busy} onClick={collect}>{ar ? "جلب البيانات" : "Fetch data"}</button>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--muted)]" : "text-[var(--danger)]"}`}>{msg.text}</p>}
    </div>
  );
}
