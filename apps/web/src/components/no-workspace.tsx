"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { lp } from "@/lib/paths";
import { shouldShowOnboarding } from "@/lib/onboarding-gate";

/** Account without a workspace: the free workspace is created automatically (nobody is asked for a licence key), then the app opens. */
export function AutoWorkspace({ locale }: { locale: string }) {
  const t = useTranslations("workspaceUi");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const started = useRef(false);
  async function create() {
    setBusy(true); setFailed(false);
    const r = await post("/api/account/workspace", "");
    if (r.ok) window.location.href = `${lp(locale)}/dashboard${shouldShowOnboarding({ projects: 0 }, window.location.host) ? "/onboarding" : ""}`; else { setFailed(true); setBusy(false); }
  }
  useEffect(() => { if (!started.current) { started.current = true; void create(); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card grid max-w-md gap-3" data-testid="workspace-auto" role="status">
      <p>{busy ? t("creating") : t("createFailed")}</p>
      {failed && <button className="btn w-fit" onClick={create}>{t("retry")}</button>}
      <p className="text-sm text-[var(--muted)]">{t("freeNote")}</p>
    </div>
  );
}

/** "Delete my account": current password + typing DELETE. Needs no workspace. */
export function DeleteAccount({ locale }: { locale: string }) {
  const t = useTranslations("deleteAccountUi");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/account/delete", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ currentPassword: f.get("current"), confirm: f.get("confirm") }) });
      if (res.ok) {
        setMsg({ ok: true, text: t("done") });
        document.cookie = "ddseo_ctx=; path=/; max-age=0";
        setTimeout(() => { window.location.href = `${lp(locale)}/sign-in`; }, 1200);
      } else setMsg({ ok: false, text: t("failed") });
    } catch { setMsg({ ok: false, text: t("failed") }); }
    setBusy(false);
  }
  return (
    <details className="mt-8 max-w-md" data-testid="delete-account">
      <summary className="cursor-pointer text-sm text-[var(--danger)]">{t("title")}</summary>
      <form onSubmit={submit} className="card mt-2 grid gap-3">
        <p className="text-sm text-[var(--muted)]">{t("warn")}</p>
        <label className="grid gap-1 text-sm">{t("password")}<input name="current" type="password" required autoComplete="current-password" className="input" /></label>
        <label className="grid gap-1 text-sm">{t("confirm")}<input name="confirm" required autoComplete="off" className="input" /></label>
        <button className="btn w-fit" disabled={busy}>{t("btn")}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
      </form>
    </details>
  );
}
