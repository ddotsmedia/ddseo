"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

type Msg = { ok: boolean; text: string } | null;

function Form({ kind }: { kind: "email" | "password" }) {
  const t = useTranslations("accountUi");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setPending(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/account/${kind}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(kind === "email"
          ? { currentPassword: f.get("current"), newEmail: f.get("next") }
          : { currentPassword: f.get("current"), newPassword: f.get("next") }),
      });
      if (res.ok) { setMsg({ ok: true, text: t(kind === "email" ? "emailDone" : "passDone") }); form.reset(); }
      else setMsg({ ok: false, text: t(res.status === 403 ? "wrong" : res.status === 409 ? "taken" : "invalid") });
    } catch {
      setMsg({ ok: false, text: t("invalid") });
    } finally {
      setPending(false);
    }
  }

  const cls = "rounded border border-[var(--border)] bg-transparent px-2 py-1";
  return (
    <form onSubmit={onSubmit} className="card flex max-w-sm flex-col gap-3">
      <h3 className="font-medium">{t(kind)}</h3>
      <label className="flex flex-col gap-1 text-sm">
        {t(kind === "email" ? "newEmail" : "newPassword")}
        <input name="next" type={kind === "email" ? "email" : "password"} required minLength={kind === "password" ? 10 : undefined} autoComplete={kind === "email" ? "email" : "new-password"} className={cls} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("current")}
        <input name="current" type="password" required autoComplete="current-password" className={cls} />
      </label>
      <button type="submit" disabled={pending} className="btn justify-center">{t("save")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>{msg.text}</p>}
    </form>
  );
}

export function AccountForms() {
  const t = useTranslations("accountUi");
  return (
    <>
      <h2 className="mt-8 font-medium">{t("title")}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Form kind="email" />
        <Form kind="password" />
      </div>
    </>
  );
}
