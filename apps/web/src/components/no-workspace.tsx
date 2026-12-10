"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { post } from "@/lib/client";

/** Account without a workspace: create it by redeeming a licence key (the API makes the workspace only for a usable key). */
export function WorkspaceRedeem({ locale }: { locale: string }) {
  const t = useTranslations("workspaceUi");
  const l = useTranslations("licenceUi");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const orgName = String(f.get("name") ?? "").trim();
    if (!orgName) { setMsg(t("orgMissing")); return; }
    setBusy(true); setMsg(null);
    const r = await post("/api/licences/redeem", "", { key: f.get("key"), orgName });
    setBusy(false);
    if (r.ok) window.location.href = `/${locale}`;
    else setMsg(r.error ?? t("failed"));
  }
  return (
    <form onSubmit={submit} className="card grid max-w-md gap-3" data-testid="workspace-redeem">
      <label className="grid gap-1 text-sm">{t("name")}<input name="name" required maxLength={120} className="input" autoComplete="organization" /></label>
      <label className="grid gap-1 text-sm">{t("key")}<input name="key" required placeholder="DDSEO-XXXX-XXXX-XXXX" className="input font-mono" autoComplete="off" /></label>
      <button className="btn w-fit" disabled={busy}>{busy ? l("redeemBtn") + "..." : t("btn")}</button>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      <p className="text-sm text-[var(--muted)]">{t("noKey")} <Link className="underline" href={`/${locale}/request-licence`}>{t("request")}</Link></p>
    </form>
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
        setTimeout(() => { window.location.href = `/${locale}/sign-in`; }, 1200);
      } else setMsg({ ok: false, text: t("failed") });
    } catch { setMsg({ ok: false, text: t("failed") }); }
    setBusy(false);
  }
  return (
    <details className="mt-8 max-w-md" data-testid="delete-account">
      <summary className="cursor-pointer text-sm text-red-700">{t("title")}</summary>
      <form onSubmit={submit} className="card mt-2 grid gap-3">
        <p className="text-sm text-[var(--muted)]">{t("warn")}</p>
        <label className="grid gap-1 text-sm">{t("password")}<input name="current" type="password" required autoComplete="current-password" className="input" /></label>
        <label className="grid gap-1 text-sm">{t("confirm")}<input name="confirm" required autoComplete="off" className="input" /></label>
        <button className="btn w-fit" disabled={busy}>{t("btn")}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-600"}>{msg.text}</p>}
      </form>
    </details>
  );
}
