"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";

type Msg = { ok: boolean; text: string } | null;
const post = async (path: string, body: unknown) => { const r = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, data: await r.json().catch(() => ({})) as any }; };

/** TOTP two-factor sign-in (Better Auth). Required for platform admins. The secret is shown once, for authenticator apps. */
export function TwoFactor() {
  const ar = useLocale() === "ar"; const t = (en: string, a: string) => (ar ? a : en);
  const [on, setOn] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ uri: string; secret: string; codes: string[] } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { fetch("/api/account/status", { credentials: "include" }).then((r) => r.json()).then((s) => setOn(!!s.twoFactor)).catch(() => setOn(false)); }, []);
  const cls = "input";
  async function enable(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setMsg(null);
    const r = await post("/api/auth/two-factor/enable", { password: new FormData(e.currentTarget).get("password") });
    if (!r.ok) return setMsg({ ok: false, text: t("Wrong password.", "كلمة المرور غير صحيحة.") });
    setSetup({ uri: r.data.totpURI, secret: new URL(r.data.totpURI).searchParams.get("secret") ?? "", codes: r.data.backupCodes ?? [] });
  }
  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await post("/api/auth/two-factor/verify-totp", { code: new FormData(e.currentTarget).get("code") });
    if (r.ok) { setOn(true); setSetup(null); setMsg({ ok: true, text: t("Two-factor sign-in is on.", "تم تفعيل الدخول بخطوتين.") }); } else setMsg({ ok: false, text: t("That code is not right. Try the current code.", "الرمز غير صحيح. جرّب الرمز الحالي.") });
  }
  async function disable(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await post("/api/auth/two-factor/disable", { password: new FormData(e.currentTarget).get("password") });
    if (r.ok) { setOn(false); setMsg({ ok: true, text: t("Two-factor sign-in is off.", "تم إيقاف الدخول بخطوتين.") }); } else setMsg({ ok: false, text: t("Wrong password.", "كلمة المرور غير صحيحة.") });
  }
  return (
    <div className="card mt-6 max-w-lg">
      <h2 className="font-medium">{t("Two-factor sign-in", "تسجيل الدخول بخطوتين")}</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("Use an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password). Required for platform admins.", "استخدم تطبيق مصادقة (Google Authenticator أو Microsoft Authenticator أو 1Password). مطلوب لمسؤولي المنصة.")}</p>
      {on === null ? null : setup ? (
        <div className="mt-3 grid gap-3 text-sm">
          <p>{t("Add this key in your authenticator app (type it in, or open the link on your phone):", "أضف هذا المفتاح في تطبيق المصادقة (اكتبه أو افتح الرابط على هاتفك):")}</p>
          <code className="break-all rounded bg-slate-100 p-2" dir="ltr">{setup.secret}</code>
          <a className="underline" href={setup.uri}>{t("Open in authenticator app", "فتح في تطبيق المصادقة")}</a>
          <p>{t("Backup codes (each works once; keep them somewhere safe):", "رموز احتياطية (كل رمز يعمل مرة واحدة؛ احفظها في مكان آمن):")}</p>
          <pre className="rounded bg-slate-100 p-2" dir="ltr">{setup.codes.join("\n")}</pre>
          <form onSubmit={verify} className="flex flex-wrap items-end gap-2"><label className="grid gap-1">{t("6-digit code", "الرمز المكوّن من 6 أرقام")}<input name="code" inputMode="numeric" autoComplete="one-time-code" required className={cls} /></label><button className="btn">{t("Confirm", "تأكيد")}</button></form>
        </div>
      ) : on ? (
        <form onSubmit={disable} className="mt-3 flex flex-wrap items-end gap-2 text-sm"><span className="font-medium text-emerald-700">{t("On", "مفعّل")}</span><label className="grid gap-1">{t("Password to turn off", "كلمة المرور للإيقاف")}<input name="password" type="password" required autoComplete="current-password" className={cls} /></label><button className="btn btn-ghost">{t("Turn off", "إيقاف")}</button></form>
      ) : (
        <form onSubmit={enable} className="mt-3 flex flex-wrap items-end gap-2 text-sm"><label className="grid gap-1">{t("Password", "كلمة المرور")}<input name="password" type="password" required autoComplete="current-password" className={cls} /></label><button className="btn">{t("Turn on", "تفعيل")}</button></form>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}
