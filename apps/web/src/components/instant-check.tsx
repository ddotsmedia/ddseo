"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { pub } from "@/lib/public-client";
import { explain, type InstantCheck } from "@/lib/instant-text";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

const ICON: Record<string, { mark: string; cls: string; en: string; ar: string }> = {
  good: { mark: "✓", cls: "bg-[var(--accent-tint)] text-[var(--accent)]", en: "Good", ar: "جيد" },
  warn: { mark: "!", cls: "bg-[var(--warn-bg)] text-[var(--warn)]", en: "Could be better", ar: "يمكن تحسينه" },
  bad: { mark: "✕", cls: "bg-[var(--danger-bg)] text-[var(--danger)]", en: "Needs fixing", ar: "يحتاج إصلاحاً" },
  unknown: { mark: "?", cls: "bg-[var(--background)] text-[var(--muted)]", en: "Not sure", ar: "غير متأكد" },
};

/** Home-page instant check: one field, five plain results in about 30 seconds, no sign-up. Nothing about the visitor's site is stored. */
export function InstantCheck({ locale, id = "instant-check", dark = false }: { locale: string; id?: string; dark?: boolean }) {
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ host: string; checks: InstantCheck[] } | null>(null);
  const lock = useRef(false);
  const out = useRef<HTMLDivElement>(null);
  const l = locale === "ar" ? "ar" : "en";
  useEffect(() => { try { const s = new URLSearchParams(window.location.search).get("site"); if (s && /^[a-z0-9.-]{3,100}$/i.test(s)) setSite(s); } catch { /* ignore */ } }, []);
  useEffect(() => { if (res) out.current?.focus(); }, [res]);
  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current || !site.trim()) return;
    lock.current = true; setBusy(true); setErr(null); setRes(null);
    const r = await pub("/api/public/instant-check", { url: site.trim() });
    if (r.ok) setRes(r.data); else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  const good = res ? res.checks.filter((c) => c.status === "good").length : 0;
  return (
    <div id={id} className="w-full max-w-2xl" data-testid="instant-check">
      <form onSubmit={run} className="flex flex-wrap gap-2" aria-label={t2({ en: "Free website check", ar: "فحص مجاني للموقع" }, locale)}>
        <input name="site" value={site} onChange={(e) => setSite(e.target.value)} required placeholder={t2({ en: "Enter your website, e.g. example.com", ar: "أدخل موقعك، مثال: example.com" }, locale)} aria-label={t2({ en: "Your website", ar: "موقعك" }, locale)} className="input min-w-0 flex-1 !text-base" dir="ltr" inputMode="url" autoComplete="url" />
        <button type="submit" disabled={busy} className={`btn ${dark ? "btn-on-dark" : ""}`}>{busy ? t2({ en: "Checking…", ar: "جارٍ الفحص…" }, locale) : t2({ en: "Free check", ar: "فحص مجاني" }, locale)}</button>
      </form>
      <ul className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs ${dark ? "text-[var(--on-dark)]" : "text-[var(--muted)]"}`}>
        {[{ en: "Free, no card", ar: "مجاني بلا بطاقة" }, { en: "About 30 seconds", ar: "نحو 30 ثانية" }, { en: "No sign-up needed", ar: "بلا تسجيل" }].map((x) => <li key={x.en}>✓ {t2(x, locale)}</li>)}
      </ul>
      {busy && <p role="status" className={`mt-3 text-sm ${dark ? "text-[var(--on-dark)]" : "text-[var(--muted)]"}`}>{t2({ en: "Reading your home page… this takes up to 30 seconds.", ar: "نقرأ صفحتك الرئيسية… يستغرق ذلك حتى 30 ثانية." }, locale)}</p>}
      {err && <p role="alert" className="mt-3 rounded bg-white/90 px-3 py-2 text-sm text-[var(--danger)]">{err}</p>}
      {res && (
        <section ref={out} tabIndex={-1} className="card mt-4 grid gap-3 text-[var(--ink)]" data-testid="instant-result" aria-label={res.host}>
          <h2 className="text-lg font-semibold">{res.host} — {good} {t2({ en: "of 5 look good", ar: "من 5 جيدة" }, locale)}</h2>
          <ul className="grid gap-2">
            {res.checks.map((c) => { const ex = explain(c, l), ic = ICON[c.status]!; return (
              <li key={c.id} className="flex gap-3" data-testid={`check-${c.id}`}>
                <span aria-hidden className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${ic.cls}`}>{ic.mark}</span>
                <span><span className="block font-medium">{ex.title} <span className="text-xs font-normal text-[var(--muted)]">· {t2(ic, locale)}</span></span><span className="block text-sm text-[var(--muted)]">{ex.text}</span></span>
              </li>); })}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`${lp(locale)}/sign-up?site=${encodeURIComponent(res.host)}`} className="btn" data-testid="instant-cta">{t2({ en: "Get the full report free", ar: "احصل على التقرير الكامل مجاناً" }, locale)}</Link>
            <span className="text-xs text-[var(--muted)]">{t2({ en: "Read from your public home page. A readiness check, not a ranking.", ar: "قراءة من صفحتك الرئيسية العامة. فحص جاهزية وليس ترتيباً." }, locale)}</span>
          </div>
        </section>
      )}
    </div>
  );
}
