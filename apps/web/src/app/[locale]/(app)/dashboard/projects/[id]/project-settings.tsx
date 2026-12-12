"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { lp } from "@/lib/paths";

async function send(method: string, path: string, org: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json", "x-org-id": org }, body: body ? JSON.stringify(body) : undefined });
    if (res.ok) return { ok: true };
    const d = await res.json().catch(() => undefined);
    return { ok: false, error: `${res.status}: ${Array.isArray(d?.message) ? d.message.join("; ") : d?.message ?? "no details"}` };
  } catch (e) { return { ok: false, error: `Network error: ${(e as Error).message}` }; }
}

export function RenameForm({ org, project, name }: { org: string; project: string; name: string }) {
  const t = useTranslations("projectsUi");
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await send("PATCH", `/api/projects/${project}`, org, { name: new FormData(e.currentTarget).get("name") });
    setMsg(r.ok ? { ok: true, text: t("saved") } : { ok: false, text: `${t("saveFailed")} ${r.error}` });
    if (r.ok) router.refresh();
  }
  return (
    <form onSubmit={submit} className="card grid max-w-xl gap-3">
      <h2 className="font-medium">{t("rename")}</h2>
      <label className="grid gap-1 text-sm">{t("name")}<input name="name" defaultValue={name} required maxLength={120} className="input" /></label>
      <button className="btn w-fit">{t("save")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
    </form>
  );
}

/** Archive hides the project and frees its domain; data is kept. A confirm dialog guards it. */
export function ArchiveProject({ org, project, name }: { org: string; project: string; name: string }) {
  const t = useTranslations("projectsUi");
  const router = useRouter();
  const locale = useLocale();
  const dlg = useRef<HTMLDialogElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    const r = await post(`/api/projects/${project}/archive`, org);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? ""); return; }
    document.cookie = "ddseo_ctx=; path=/; max-age=0";
    dlg.current?.close();
    router.push(`${lp(locale)}/dashboard/projects`);
    router.refresh();
  }
  return (
    <div className="card grid max-w-xl gap-3 border-[var(--danger)]">
      <h2 className="font-medium">{t("archiveTitle")}</h2>
      <p className="text-sm text-[var(--muted)]">{t("archiveBody")}</p>
      <button className="btn btn-ghost w-fit text-[var(--danger)]" onClick={() => { setErr(null); dlg.current?.showModal(); }}>{t("archive")}</button>
      <dialog ref={dlg} className="m-auto w-[min(28rem,92vw)] rounded-xl border border-[var(--border)] p-5 backdrop:bg-black/40" aria-labelledby="archive-h">
        <h3 id="archive-h" className="text-lg font-semibold">{t("confirmTitle", { name })}</h3>
        <p className="mt-2 text-sm text-[var(--muted)]">{t("confirmBody")}</p>
        {err && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{t("archiveFailed")} {err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={() => dlg.current?.close()}>{t("cancel")}</button>
          <button className="btn bg-[var(--danger)]" disabled={busy} onClick={confirm}>{t("confirmArchive")}</button>
        </div>
      </dialog>
    </div>
  );
}
