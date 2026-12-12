"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { qrDataUrl, secretFromUri } from "@/lib/totp";

type Msg = { ok: boolean; text: string } | null;
const post = async (path: string, body: unknown) => { const r = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, data: await r.json().catch(() => ({})) as any }; };

/** TOTP two-factor sign-in (Better Auth). Required for platform admins. The secret is shown once, for authenticator apps. */
export function TwoFactor() {
  const ar = useLocale() === "ar"; const t = (en: string, a: string) => (ar ? a : en);
  const [on, setOn] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ uri: string; secret: string; codes: string[] } | null>(null);
  const [qr, setQr] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState("");
  useEffect(() => { setQr(""); if (setup?.uri) qrDataUrl(setup.uri).then(setQr).catch(() => setQr("")); }, [setup?.uri]);
  const copy = (k: string, v: string) => { navigator.clipboard?.writeText(v).then(() => { setCopied(k); setTimeout(() => setCopied(""), 2000); }).catch(() => {}); };
  const download = (v: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([v + "\n"], { type: "text/plain" })); a.download = "ddseo-backup-codes.txt"; a.click(); URL.revokeObjectURL(a.href); };
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { fetch("/api/account/status", { credentials: "include" }).then((r) => r.json()).then((s) => setOn(!!s.twoFactor)).catch(() => setOn(false)); }, []);
  const cls = "input";
  async function enable(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setMsg(null);
    const r = await post("/api/auth/two-factor/enable", { password: new FormData(e.currentTarget).get("password") });
    if (!r.ok) return setMsg({ ok: false, text: t("Wrong password.", "كلمة المرور غير صحيحة.") });
    setSetup({ uri: r.data.totpURI, secret: secretFromUri(r.data.totpURI), codes: r.data.backupCodes ?? [] });
  }
  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await post("/api/auth/two-factor/verify-totp", { code: new FormData(e.currentTarget).get("code") });
    if (r.ok) { setOn(true); setCodes(setup?.codes ?? []); setSetup(null); setMsg({ ok: true, text: t("Two-factor sign-in is on.", "تم تفعيل الدخول بخطوتين.") }); } else setMsg({ ok: false, text: t("That code is not right. Try the current code.", "الرمز غير صحيح. جرّب الرمز الحالي.") });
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
      {on === null ? null : codes ? (
        <div className="mt-3 grid gap-3 text-sm" data-testid="backup-codes">
          <p>{t("Backup codes. Each works once if you lose your authenticator. They are shown only now.", "رموز احتياطية. يعمل كل رمز مرة واحدة إذا فقدت تطبيق المصادقة. تظهر الآن فقط.")}</p>
          <pre className="overflow-x-auto rounded bg-[var(--background)] p-2" dir="ltr">{codes.join("\n")}</pre>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-ghost" onClick={() => copy("codes", codes.join("\n"))}>{copied === "codes" ? t("Copied", "تم النسخ") : t("Copy", "نسخ")}</button><button type="button" className="btn btn-ghost" onClick={() => download(codes.join("\n"))}>{t("Download", "تنزيل")}</button><button type="button" className="btn" data-testid="codes-saved" onClick={() => setCodes(null)}>{t("Saved them", "حفظتها")}</button></div>
        </div>
      ) : setup ? (
        <div className="mt-3 grid gap-3 text-sm">
          <p>{t("Scan this QR code with your authenticator app.", "امسح رمز QR هذا بتطبيق المصادقة.")}</p>
          {qr ? <img src={qr} alt={t("Two-factor QR code", "رمز QR للمصادقة الثنائية")} width={224} height={224} className="max-w-full rounded bg-white" data-testid="totp-qr" /> : <div className="h-56 w-56 max-w-full animate-pulse rounded bg-[var(--background)]" />}
          <p className="text-[var(--muted)]">{t("Can't scan? In your authenticator app choose 'Enter a setup key'", "لا يمكنك المسح؟ في تطبيق المصادقة اختر «إدخال مفتاح الإعداد»")}</p>
          <div className="flex flex-wrap items-center gap-2"><code className="break-all rounded bg-[var(--background)] p-2" dir="ltr" data-testid="totp-secret">{setup.secret}</code><button type="button" className="btn btn-ghost" onClick={() => copy("key", setup.secret)}>{copied === "key" ? t("Copied", "تم النسخ") : t("Copy", "نسخ")}</button></div>
          <form onSubmit={verify} className="flex flex-wrap items-end gap-2"><label className="grid gap-1">{t("6-digit code", "الرمز المكوّن من 6 أرقام")}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className={cls} /></label><button className="btn">{t("Confirm", "تأكيد")}</button></form>
        </div>
      ) : on ? (
        <form onSubmit={disable} className="mt-3 flex flex-wrap items-end gap-2 text-sm"><span className="font-medium text-[var(--accent)]">{t("On", "مفعّل")}</span><label className="grid gap-1">{t("Password to turn off", "كلمة المرور للإيقاف")}<input name="password" type="password" required autoComplete="current-password" className={cls} /></label><button className="btn btn-ghost">{t("Turn off", "إيقاف")}</button></form>
      ) : (
        <form onSubmit={enable} className="mt-3 flex flex-wrap items-end gap-2 text-sm"><label className="grid gap-1">{t("Password", "كلمة المرور")}<input name="password" type="password" required autoComplete="current-password" className={cls} /></label><button className="btn">{t("Turn on", "تفعيل")}</button></form>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>{msg.text}</p>}
    </div>
  );
}
