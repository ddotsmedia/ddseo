"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { lp } from "@/lib/paths";
import { shouldShowOnboarding } from "@/lib/onboarding-gate";
import { SignedInRedirect } from "@/components/signed-in-redirect";

/** Free account: no card, no licence key. Sign-up creates the account and its free workspace, then onboarding starts. */
/** Only same-site paths are followed after sign-in (invitation links). */
const nextPath = () => { try { const n = new URLSearchParams(window.location.search).get("next"); return n && new RegExp("^/(ar/)?[A-Za-z0-9_-][A-Za-z0-9_/?=&%.-]*$").test(n) && !n.startsWith("//") ? n : null; } catch { return null; } };
export default function SignUp() {
  const t = useTranslations("signUp");
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // A site typed in the home-page instant check is carried to onboarding question 1.
  useEffect(() => { try { const s = new URLSearchParams(window.location.search).get("site"); if (s && /^[a-z0-9.-]{3,100}$/i.test(s)) sessionStorage.setItem("ddseo_site", s); } catch { /* storage unavailable */ } }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim(), password = String(f.get("password") ?? "");
    if (password.length < 10) { setError(t("shortPassword")); return; }
    setPending(true); setError(null);
    try {
      const res = await fetch("/api/auth/sign-up/email", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, name: email.split("@")[0] }) });
      if (!res.ok) { const d = await res.json().catch(() => ({})); setError(res.status === 403 ? t("closed") : /exist/i.test(String(d?.message ?? "")) ? t("exists") : t("failed")); setPending(false); return; }
      const nx = nextPath();
      if (nx) { window.location.href = nx; return; }   // an invitation link: join that workspace instead of creating a free one first
      const w = await post("/api/account/workspace", "");
      window.location.href = `${lp(locale)}/dashboard${w.ok && shouldShowOnboarding({ projects: 0 }, window.location.host) ? "/onboarding" : ""}`;
    } catch { setError(t("failed")); setPending(false); }
  }

  return (
    <section className="mx-auto w-full max-w-sm" data-testid="sign-up">
      <SignedInRedirect />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("sub")}</p>
      <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">{t("email")}<input name="email" type="email" required autoComplete="email" dir="ltr" className="input" /></label>
        <label className="flex flex-col gap-1 text-sm">{t("password")}<input name="password" type="password" required minLength={10} autoComplete="new-password" className="input" /><span className="text-xs text-[var(--muted)]">{t("passwordHint")}</span></label>
        <button type="submit" disabled={pending} className="btn justify-center">{pending ? t("working") : t("submit")}</button>
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
      </form>
      <ul className="mt-4 grid gap-1 text-xs text-[var(--muted)]">{[t("tick1"), t("tick2"), t("tick3")].map((x) => <li key={x}>✓ {x}</li>)}</ul>
      <p className="mt-4 text-sm">{t("have")} <a className="underline" href={`${lp(locale)}/sign-in`}>{t("signIn")}</a></p>
    </section>
  );
}
