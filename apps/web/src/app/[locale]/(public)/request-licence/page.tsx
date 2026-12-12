"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void }) => void } } }

/** Request a Growth key in two short steps. Step 1: email + website. Step 2 (optional, after the confirmation screen): company, phone, what for. */
export default function RequestLicence() {
  const locale = useLocale();
  const [email, setEmail] = useState(""); const [site, setSite] = useState("");
  const [company, setCompany] = useState(""); const [phone, setPhone] = useState(""); const [note, setNote] = useState("");
  const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<{ devVerifyUrl?: string; statusToken?: string } | null>(null);
  const [more, setMore] = useState<"idle" | "saving" | "saved">("idle");
  const box = useRef<HTMLDivElement>(null); const lock = useRef(false);
  useEffect(() => { try { const q = new URLSearchParams(window.location.search); const s = q.get("site"), e = q.get("email"); if (s && /^[a-z0-9.-]{3,100}$/i.test(s)) setSite(s); if (e && e.length < 200) setEmail(e); } catch { /* ignore */ } }, []);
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
    const r = await pub("/api/public/licence-request", { email, site, locale, turnstileToken: token });
    if (r.ok) setSent(r.data); else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  async function saveMore(e: React.FormEvent) {
    e.preventDefault();
    if (!sent?.statusToken) return;
    setMore("saving"); setErr(null);
    const r = await pub("/api/public/licence-request/details", { statusToken: sent.statusToken, company, phone, note });
    if (r.ok) setMore("saved"); else { setErr(r.error ?? null); setMore("idle"); }
  }
  return (
    <div className="mx-auto w-full max-w-md" data-testid="licence-request">
      <h1 className="text-3xl font-semibold">{t2({ en: "Get a Growth key", ar: "احصل على مفتاح Growth" }, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2({ en: "You can use DDSEO free without a key. A Growth key gives you more projects, pages and checks for 90 days. It is free: one per email address and company.", ar: "يمكنك استخدام DDSEO مجاناً بدون مفتاح. مفتاح Growth يمنحك مشاريع وصفحات وفحوصاً أكثر لمدة 90 يوماً. وهو مجاني: واحد لكل بريد وشركة." }, locale)}</p>
      <ol className="mt-3 flex gap-2 text-xs" aria-label={t2({ en: "Steps", ar: "الخطوات" }, locale)}>
        {[{ en: "1. Email and website", ar: "1. البريد والموقع" }, { en: "2. A little more (optional)", ar: "2. المزيد (اختياري)" }].map((s, i) => <li key={i} className={`rounded-full px-2 py-0.5 ${(sent ? 1 : 0) === i ? "bg-[var(--accent-tint)] font-semibold text-[var(--accent)]" : "text-[var(--muted)]"}`} aria-current={(sent ? 1 : 0) === i ? "step" : undefined}>{t2(s, locale)}</li>)}
      </ol>
      {sent ? (
        <div className="mt-4 grid gap-4">
          <div className="card p-4" role="status">
            <p className="font-medium">{t2({ en: "Check your email", ar: "تحقق من بريدك" }, locale)}</p>
            <p className="mt-1 text-sm">{t2({ en: "We sent a confirmation link. It is valid for 48 hours. Your key is sent once you confirm.", ar: "أرسلنا رابط تأكيد صالحاً لمدة 48 ساعة. يُرسل مفتاحك بعد التأكيد." }, locale)}</p>
            {sent.statusToken && <p className="mt-2 text-sm"><Link className="underline" href={`${lp(locale)}/request-licence/status?token=${sent.statusToken}`} data-testid="status-link">{t2({ en: "Follow your request here", ar: "تابع طلبك هنا" }, locale)}</Link></p>}
            {sent.devVerifyUrl && <p className="mt-3 break-all text-xs text-[var(--muted)]">Dev only (no mail provider configured): <a className="underline" href={sent.devVerifyUrl}>{sent.devVerifyUrl}</a></p>}
          </div>
          {more === "saved" ? <p role="status" className="card p-3 text-sm">{t2({ en: "Thank you. We saved your details.", ar: "شكراً. حفظنا بياناتك." }, locale)}</p> : (
            <form onSubmit={saveMore} className="grid gap-3" aria-label={t2({ en: "A little more about you", ar: "المزيد عنك" }, locale)}>
              <h2 className="font-medium">{t2({ en: "A little more about you (optional)", ar: "المزيد عنك (اختياري)" }, locale)}</h2>
              <label className="grid gap-1 text-sm">{t2({ en: "Company", ar: "الشركة" }, locale)}<input name="company" value={company} onChange={(e) => setCompany(e.target.value)} className="input" autoComplete="organization" /></label>
              <label className="grid gap-1 text-sm">{t2({ en: "Phone or WhatsApp", ar: "الهاتف أو واتساب" }, locale)}<input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" autoComplete="tel" inputMode="tel" dir="ltr" /></label>
              <label className="grid gap-1 text-sm">{t2({ en: "What will you use DDSEO for?", ar: "ما استخدامك لـ DDSEO؟" }, locale)}<textarea name="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="input" rows={3} /></label>
              <button type="submit" disabled={more === "saving" || !(company || phone || note)} className="btn btn-ghost justify-center">{t2({ en: "Save details", ar: "حفظ البيانات" }, locale)}</button>
              {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
            </form>
          )}
        </div>
      ) : (
        <form onSubmit={go} className="mt-5 grid gap-3">
          <label className="grid gap-1 text-sm">{t2({ en: "Email", ar: "البريد الإلكتروني" }, locale)}<input name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" autoComplete="email" dir="ltr" /></label>
          <label className="grid gap-1 text-sm">{t2({ en: "Your website", ar: "موقعك" }, locale)}<input name="site" value={site} onChange={(e) => setSite(e.target.value)} className="input" autoComplete="url" inputMode="url" placeholder="example.com" dir="ltr" /></label>
          {SITE_KEY && <div ref={box} />}
          <button type="submit" disabled={busy} className="btn justify-center">{t2({ en: "Send confirmation email", ar: "أرسل رسالة التأكيد" }, locale)}</button>
          {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
          <p className="text-xs text-[var(--muted)]">{t2({ en: "No sign-up needed to ask. Already using the free plan? Sign in and enter the key under Settings, then Plan.", ar: "لا حاجة للتسجيل للطلب. تستخدم الخطة المجانية؟ سجّل الدخول وأدخل المفتاح في الإعدادات ثم الخطة." }, locale)}</p>
        </form>
      )}
    </div>
  );
}
