"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { lp } from "@/lib/paths";
import { SignedInRedirect } from "@/components/signed-in-redirect";

// Better Auth lives on the API (/api/auth/*). The base URL is public because the browser posts to it.
const AUTH_URL = ""; // same-origin: next.config rewrites /api/* to the API

/** Only same-site paths are followed after sign-in (invitation links). */
const nextPath = () => { try { const n = new URLSearchParams(window.location.search).get("next"); return n && new RegExp("^/(ar/)?[A-Za-z0-9_-][A-Za-z0-9_/?=&%.-]*$").test(n) && !n.startsWith("//") ? n : null; } catch { return null; } };
export default function SignIn() {
  const t = useTranslations("signIn");
  const locale = useLocale();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [needCode, setNeedCode] = useState(false);
  const ar = locale === "ar";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(false);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch(`${AUTH_URL}/api/auth/sign-in/email`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(true); else if (data?.twoFactorRedirect) setNeedCode(true); else window.location.href = nextPath() ?? `${lp(locale)}/dashboard`;
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setPending(true); setError(false);
    try {
      const res = await fetch(`${AUTH_URL}/api/auth/two-factor/verify-totp`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: new FormData(e.currentTarget).get("code") }) });
      if (res.ok) window.location.href = nextPath() ?? `${lp(locale)}/dashboard`; else setError(true);
    } catch { setError(true); } finally { setPending(false); }
  }

  if (needCode) return (
    <section className="max-w-sm">
      <h1 className="text-2xl font-semibold">{ar ? "رمز التحقق" : "Verification code"}</h1>
      <form onSubmit={onCode} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">{ar ? "الرمز من تطبيق المصادقة" : "Code from your authenticator app"}<input name="code" inputMode="numeric" autoComplete="one-time-code" required className="rounded border border-[var(--border)] bg-transparent px-2 py-1" /></label>
        <button type="submit" disabled={pending} className="btn justify-center">{ar ? "تأكيد" : "Confirm"}</button>
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{ar ? "الرمز غير صحيح." : "That code is not right."}</p>}
      </form>
    </section>
  );

  return (
    <section className="max-w-sm">
      <SignedInRedirect />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("email")}
          <input name="email" type="email" required autoComplete="email" className="rounded border border-[var(--border)] bg-transparent px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("password")}
          <input name="password" type="password" required autoComplete="current-password" className="rounded border border-[var(--border)] bg-transparent px-2 py-1" />
        </label>
        <button type="submit" disabled={pending} className="btn justify-center">
          {t("submit")}
        </button>
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{t("failed")}</p>}
      </form>
      <p className="mt-3 text-sm"><a className="underline" href={`${lp(locale)}/forgot-password`}>{ar ? "نسيت كلمة المرور؟" : "Forgot your password?"}</a> · <a className="underline" href={`${lp(locale)}/sign-up`}>{ar ? "إنشاء حساب مجاني" : "Create a free account"}</a></p>
    </section>
  );
}
