"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { lp } from "@/lib/paths";
import { SignedInRedirect } from "@/components/signed-in-redirect";

export default function Reset() {
  const locale = useLocale(), ar = locale === "ar";
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const token = new URLSearchParams(window.location.search).get("token");
    const r = await fetch("/api/auth/reset-password", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ newPassword: new FormData(e.currentTarget).get("password"), token }) }).catch(() => null);
    setState(r?.ok ? "done" : "error");
  }
  return (
    <section className="max-w-sm">
      <SignedInRedirect />
      <h1 className="text-2xl font-semibold">{ar ? "كلمة مرور جديدة" : "Choose a new password"}</h1>
      {state === "done" ? <p role="status" className="mt-4 text-sm">{ar ? "تم التغيير." : "Password changed."} <a className="underline" href={`${lp(locale)}/sign-in`}>{ar ? "تسجيل الدخول" : "Sign in"}</a></p> : (
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">{ar ? "كلمة المرور الجديدة (10 أحرف على الأقل)" : "New password (10+ characters)"}<input name="password" type="password" minLength={10} required autoComplete="new-password" className="rounded border border-[var(--border)] bg-transparent px-2 py-1" /></label>
          <button className="btn justify-center">{ar ? "حفظ" : "Save"}</button>
          {state === "error" && <p role="alert" className="text-sm text-[var(--danger)]">{ar ? "الرابط غير صالح أو منتهٍ." : "This link is invalid or has expired."}</p>}
        </form>
      )}
    </section>
  );
}
