"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { lp } from "@/lib/paths";
import { SignedInRedirect } from "@/components/signed-in-redirect";

export default function Forgot() {
  const ar = useLocale() === "ar", locale = useLocale();
  const [done, setDone] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await fetch("/api/auth/request-password-reset", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: new FormData(e.currentTarget).get("email"), redirectTo: `${window.location.origin}${lp(locale)}/reset-password` }) }).catch(() => {});
    setDone(true);   // same answer whether or not the address exists
  }
  return (
    <section className="max-w-sm">
      <SignedInRedirect />
      <h1 className="text-2xl font-semibold">{ar ? "استعادة كلمة المرور" : "Reset your password"}</h1>
      {done ? <p role="status" className="mt-4 text-sm">{ar ? "إذا كان البريد مسجلاً فقد أرسلنا رابط إعادة التعيين." : "If that email has an account, we sent a reset link."}</p> : (
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">Email<input name="email" type="email" required autoComplete="email" className="rounded border border-[var(--border)] bg-transparent px-2 py-1" /></label>
          <button className="btn justify-center">{ar ? "إرسال الرابط" : "Send reset link"}</button>
        </form>
      )}
    </section>
  );
}
