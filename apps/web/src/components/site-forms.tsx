"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void }) => void } } }

function Turnstile({ onToken }: { onToken: (t: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SITE_KEY) return;
    const render = () => { if (box.current && window.turnstile && !box.current.hasChildNodes()) window.turnstile.render(box.current, { sitekey: SITE_KEY, callback: onToken }); };
    if (window.turnstile) { render(); return; }
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js"; s.async = true; s.onload = render; document.head.appendChild(s);
  }, [onToken]);
  return SITE_KEY ? <div ref={box} /> : null;
}

export function ContactForm() {
  const locale = useLocale();
  const [f, setF] = useState({ name: "", email: "", message: "" }); const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false); const lock = useRef(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null);
    const r = await pub("/api/public/contact", { ...f, locale, turnstileToken: token });
    if (r.ok) setDone(true); else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  if (done) return <p role="status" className="card p-4" data-testid="contact-done">{t2({ en: "Thank you. We received your message and will reply by email.", ar: "شكرًا لك. استلمنا رسالتك وسنرد عليك بالبريد الإلكتروني." }, locale)}</p>;
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  return (
    <form onSubmit={go} className="grid max-w-xl gap-3" data-testid="contact-form">
      <label className="grid gap-1 text-sm">{L("Your name", "اسمك")}<input className="input" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">{L("Email", "البريد الإلكتروني")}<input className="input" type="email" required dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">{L("Message", "الرسالة")}<textarea className="input" required rows={6} minLength={10} maxLength={4000} dir="auto" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></label>
      <Turnstile onToken={setToken} />
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      <button type="submit" disabled={busy} className="btn w-fit">{busy ? "…" : L("Send message", "أرسل الرسالة")}</button>
    </form>
  );
}

/** Double opt-in: the address is added only after the link in the email is opened. */
export function NewsletterForm({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const [email, setEmail] = useState(""); const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [sent, setSent] = useState<{ devConfirmUrl?: string } | null>(null); const lock = useRef(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null);
    const r = await pub("/api/public/newsletter", { email, locale, turnstileToken: token });
    if (r.ok) setSent(r.data); else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  if (sent) return (
    <div role="status" className="text-sm" data-testid="newsletter-sent">
      <p>{L("Check your email and click the link to confirm. Until you do, you are not subscribed.", "افتح بريدك واضغط الرابط للتأكيد. إلى أن تفعل لن يتم اشتراكك.")}</p>
      {sent.devConfirmUrl && <p className="mt-1 break-all" dir="ltr"><a className="underline" href={sent.devConfirmUrl}>{sent.devConfirmUrl}</a></p>}
    </div>
  );
  return (
    <form onSubmit={go} className={compact ? "grid gap-2" : "grid max-w-md gap-2"} data-testid="newsletter-form">
      <label className="text-sm font-medium" htmlFor="nl-email">{L("Get new guides and updates by email", "احصل على الأدلة والتحديثات الجديدة بالبريد")}</label>
      <div className="flex gap-2"><input id="nl-email" className="input min-w-0 flex-1" type="email" required dir="ltr" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /><button type="submit" disabled={busy} className="btn">{busy ? "…" : L("Subscribe", "اشترك")}</button></div>
      <Turnstile onToken={setToken} />
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      <p className="text-xs text-[var(--muted)]">{L("We email you a confirmation link first. Unsubscribe any time.", "نرسل لك رابط تأكيد أولًا. ويمكنك إلغاء الاشتراك في أي وقت.")}</p>
    </form>
  );
}

export function NewsletterAction({ action }: { action: "confirm" | "unsubscribe" }) {
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "busy" | "ok" | "bad">("idle");
  const [token, setToken] = useState("");
  useEffect(() => { try { setToken(new URLSearchParams(window.location.search).get("token") ?? ""); } catch { /* ignore */ } }, []);
  async function go() {
    setState("busy");
    const r = await pub(`/api/public/newsletter/${action}`, { token });
    setState(r.ok ? "ok" : "bad");
  }
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  if (state === "ok") return <p role="status" className="card p-4">{action === "confirm" ? L("You are subscribed. Thank you.", "تم اشتراكك. شكرًا لك.") : L("You are unsubscribed.", "تم إلغاء اشتراكك.")}</p>;
  return (
    <div className="grid max-w-md gap-3">
      <button onClick={go} disabled={!token || state === "busy"} className="btn w-fit" data-testid="newsletter-action">{action === "confirm" ? L("Confirm my subscription", "أكّد اشتراكي") : L("Unsubscribe", "إلغاء الاشتراك")}</button>
      {state === "bad" && <p role="alert" className="text-sm text-[var(--danger)]">{L("This link is not valid or has expired.", "هذا الرابط غير صالح أو انتهت صلاحيته.")}</p>}
      {!token && <p className="text-sm text-[var(--muted)]">{L("Open the link from your email.", "افتح الرابط من بريدك.")}</p>}
    </div>
  );
}
