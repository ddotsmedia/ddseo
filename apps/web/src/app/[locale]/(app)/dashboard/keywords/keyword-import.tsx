"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { del, describeError } from "@/lib/client";

export type ImportRow = { id: string; filename: string | null; row_count: number; status: string; created_at: string; is_demo: boolean; imported: number };
type Result = { imported: number; skipped: number; reasons: string[] };
const MAX_BYTES = 2 * 1024 * 1024;

/** CSV keyword import: upload, plain results summary, history with delete. Viewers see the history only. */
export function KeywordImport({ org, project, canWrite, imports }: { org: string; project: string; canWrite: boolean; imports: ImportRow[] }) {
  const t = useTranslations("keywordsUi");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function upload(file: File) {
    setResult(null);
    if (file.size > MAX_BYTES) { setMsg({ ok: false, text: t("importTooBig") }); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/projects/${project}/keywords/import?filename=${encodeURIComponent(file.name)}`, { method: "POST", credentials: "include", headers: { "content-type": "text/csv; charset=utf-8", "x-org-id": org }, body: await file.text() });
      const data = await res.json().catch(() => undefined);
      if (!res.ok) { setMsg({ ok: false, text: `${t("importFailed")} ${describeError(res.status, data)}` }); return; }
      const reasons = [...new Set((data.skippedRows as { reason: string }[]).map((s) => t(`reasons.${s.reason}`)))];
      setResult({ imported: data.imported, skipped: data.skipped, reasons });
      setMsg({ ok: true, text: t("importResult", { imported: data.imported, skipped: data.skipped }) });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: t("importFailed") });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const r = await del(`/api/projects/${project}/keywords/imports/${id}`, org);
    if (r.ok) router.refresh();
  }

  return (
    <div className="card grid gap-3" data-testid="keyword-import">
      <h2 className="font-medium">{t("importTitle")}</h2>
      <p className="text-sm text-[var(--muted)]">{t("importHelp")}</p>
      {canWrite ? (
        <label className="btn w-fit cursor-pointer">
          {busy ? t("importBusy") : t("importPick")}
          <input type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        </label>
      ) : <p className="text-sm text-[var(--muted)]">{t("importNoWrite")}</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
      {result && result.reasons.length > 0 && <ul className="grid gap-1 text-xs text-[var(--muted)]">{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {imports.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("importEmpty")}</p> : (
        <ul className="grid gap-1 text-sm">
          {imports.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] py-1.5">
              <span className="break-all">{i.filename ?? "CSV"} · {i.created_at.slice(0, 10)} · {i.imported} / {i.row_count}</span>
              <span className="flex items-center gap-3">
                {i.is_demo && <span className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-2 py-0.5 text-xs text-[var(--warn)]" data-testid="sample-badge">{t("importSample")}</span>}
                {canWrite && <button className="text-xs text-[var(--danger)] underline" onClick={() => remove(i.id)}>{t("importDelete")}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
