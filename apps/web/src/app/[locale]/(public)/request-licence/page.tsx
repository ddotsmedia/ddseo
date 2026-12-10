"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void }) => void } } }

export default function RequestLicence() {
  const locale = useLocale();
  const [email, setEmail] = useState(""); const [company, setCompany] = useState(""); const [site, setSite] = useState(""); const [note, setNote] = useState("");
  const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<{ devVerifyUrl?: string } | null>(null);
  const box = useRef<HTMLDivElement>(null); const lock = useRef(false);
  useEffect(() => {
    if (!SITE_KEY) return;
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js"; s.async = true;
    s.onload = () => { if (box.current && window.turnstile) window.turnstile.render(box.current, { sitekey: SITE_KEY, callback: setToken }); };
    document.head.appendChild(s);
  }, []);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null);
    const r = await pub("/api/public/licence-request", { email, company, site, note, locale, turnstileToken: token });
    if (r.ok) setSent(r.data); else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-semibold">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجانيًا" }, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2({ en: "A free licence lasts 90 days. One per email address and company. We email a link to confirm your address, then show your key.", ar: "الترخيص المجاني لمدة 90 يومًا. واحد لكل بريد إلكتروني وشركة. نرسل رابطًا لتأكيد بريدك ثم نعرض مفتاحك." }, locale)}</p>
      {sent ? (
        <div className="card mt-5 p-4" role="status">
          <p className="font-medium">{t2({ en: "Check your email", ar: "تحقق من بريدك" }, locale)}</p>
          <p className="mt-1 text-sm">{t2({ en: "We sent a confirmation link. It is valid for 48 hours.", ar: "أرسلنا رابط تأكيد صالحًا لمدة 48 ساعة." }, locale)}</p>
          {sent.devVerifyUrl && <p className="mt-3 break-all text-xs text-[var(--muted)]">Dev only (no mail provider configured): <a className="underline" href={sent.devVerifyUrl}>{sent.devVerifyUrl}</a></p>}
        </div>
      ) : (
        <form onSubmit={go} className="mt-5 grid gap-3">
          <label className="grid gap-1 text-sm">{t2({ en: "Work email", ar: "البريد الإلكتروني" }, locale)}<input name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" autoComplete="email" /></label>
          <label className="grid gap-1 text-sm">{t2({ en: "Company (optional)", ar: "الشركة (اختياري)" }, locale)}<input name="company" value={company} onChange={(e) => setCompany(e.target.value)} className="input" autoComplete="organization" /></label>
          <label className="grid gap-1 text-sm">{t2({ en: "Website (optional)", ar: "الموقع (اختياري)" }, locale)}<input name="site" value={site} onChange={(e) => setSite(e.target.value)} className="input" autoComplete="url" /></label>
          <label className="grid gap-1 text-sm">{t2({ en: "What will you use DDSEO for? (optional)", ar: "ما استخدامك لـ DDSEO؟ (اختياري)" }, locale)}<textarea name="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="input" rows={3} /></label>
          {SITE_KEY && <div ref={box} />}
          <button type="submit" disabled={busy} className="btn justify-center">{t2({ en: "Send confirmation email", ar: "أرسل رسالة التأكيد" }, locale)}</button>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        </form>
      )}
    </div>
  );
}
