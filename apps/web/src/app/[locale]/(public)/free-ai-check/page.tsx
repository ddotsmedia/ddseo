"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { ASSISTANT_TEXT, TRUST_TICKS, prefillSite } from "@/lib/prefill";
import { lp } from "@/lib/paths";

type R = { host: string; aiBots: { bot: string; status: string }[]; llmsTxt: string; structuredData: { types: string[]; organisation: boolean }; sitemapDeclared: boolean | null; answerSampling: { status: string; samples?: { prompt: string; mentioned: boolean; cited: boolean }[] }; assistants?: { id: string; name: string; status: string; tested: number }[]; note: string };

export default function FreeAiCheck() {
  const locale = useLocale();
  const [url, setUrl] = useState(""); const [brand, setBrand] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [r, setR] = useState<R | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const lock = useRef(false);
  // Personalised audit link: /free-ai-check?site=example.com pre-fills the site (a plain host name only).
  useEffect(() => { const h = prefillSite(new URLSearchParams(window.location.search).get("site")); if (h) { setTarget(h); setUrl(h); } }, []);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null); setR(null);
    const x = await pub("/api/public/ai-check", { url, brand });
    if (x.ok) setR(x.data); else setErr(x.error ?? null);
    lock.current = false; setBusy(false);
  }
  const yn = (v: boolean | null) => (v === null ? t2({ en: "unknown", ar: "غير معروف" }, locale) : v ? t2({ en: "yes", ar: "نعم" }, locale) : t2({ en: "no", ar: "لا" }, locale));
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-semibold" data-testid="aicheck-title">{target ? <>{t2({ en: "Free AI visibility check for", ar: "فحص مجاني للظهور في الذكاء الاصطناعي لموقع" }, locale)} <span dir="ltr">{target}</span></> : t2({ en: "Free AI visibility check", ar: "فحص مجاني للظهور في الذكاء الاصطناعي" }, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2({ en: "Check whether AI crawlers can read your site and which AI-readiness signals are present. Add your brand to sample AI answers when that is available.", ar: "افحص هل تستطيع زواحف الذكاء قراءة موقعك وما إشارات الجاهزية الموجودة. أضف اسم علامتك لعيّنة من إجابات الذكاء عند توفرها." }, locale)}</p>
      <form onSubmit={go} className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="example.com" className="input min-w-0" aria-label="Website" />
        <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t2({ en: "Brand name (optional)", ar: "اسم العلامة (اختياري)" }, locale)} className="input min-w-0" aria-label="Brand" />
        <button type="submit" disabled={busy} className="btn">{busy ? "…" : t2({ en: "Check", ar: "افحص" }, locale)}</button>
      </form>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]" data-testid="trust-ticks">{TRUST_TICKS.map((x) => <li key={x.en}>✓ {t2(x, locale)}</li>)}</ul>
      {err && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{err}</p>}
      {r && (
        <section className="mt-8 grid gap-5" data-testid="aicheck-result">
          <h2 className="text-xl font-semibold">{r.host}</h2>
          <div data-testid="assistant-cards"><h3 className="font-medium">{t2({ en: "What each AI assistant says about you", ar: "ماذا يقول كل مساعد ذكاء عنك" }, locale)}</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(r.assistants ?? []).map((a) => <li key={a.id} className="card p-3" data-status={a.status}><div className="font-medium">{a.name}</div><div className="mt-1 text-sm">{t2(ASSISTANT_TEXT[a.status] ?? ASSISTANT_TEXT.not_tested!, locale)}</div>{a.tested > 0 && <div className="text-xs text-[var(--muted)]">{t2({ en: `${a.tested} question(s) tested`, ar: `${a.tested} سؤال مُختبر` }, locale)}</div>}</li>)}</ul>
            {r.answerSampling.status !== "ok" && <p className="mt-2 text-xs text-[var(--muted)]">{t2({ en: "Not tested means we did not ask that assistant. It is not the same as not being mentioned.", ar: "لم يُختبر يعني أننا لم نسأل ذلك المساعد، وهذا لا يعني أنه لا يذكرك." }, locale)}</p>}</div>
          <div><h3 className="font-medium">{t2({ en: "AI crawler access (robots.txt)", ar: "وصول زواحف الذكاء (robots.txt)" }, locale)}</h3><ul className="mt-2 flex flex-wrap gap-2 text-sm">{r.aiBots.map((b) => <li key={b.bot} className="card px-3 py-1">{b.bot}: {b.status}</li>)}</ul></div>
          <ul className="grid gap-1 text-sm">
            <li>llms.txt: {r.llmsTxt}</li>
            <li>{t2({ en: "Organisation structured data", ar: "بيانات المنظمة المنظمة (Schema)" }, locale)}: {yn(r.structuredData.organisation)}{r.structuredData.types.length ? ` (${r.structuredData.types.join(", ")})` : ""}</li>
            <li>{t2({ en: "Sitemap declared in robots.txt", ar: "خريطة الموقع معلنة في robots.txt" }, locale)}: {yn(r.sitemapDeclared)}</li>
          </ul>
          <div>
            <h3 className="font-medium">{t2({ en: "AI answer sample", ar: "عيّنة من إجابات الذكاء" }, locale)}</h3>
            {r.answerSampling.status === "ok"
              ? <ul className="mt-2 grid gap-1 text-sm">{r.answerSampling.samples!.map((s) => <li key={s.prompt}>“{s.prompt}” — {t2({ en: "mentioned", ar: "مذكور" }, locale)}: {yn(s.mentioned)}, {t2({ en: "cited", ar: "مستشهد به" }, locale)}: {yn(s.cited)}</li>)}</ul>
              : <p className="mt-1 text-sm text-[var(--muted)]">{t2({ en: "Not run — answer sampling is not available in this free check right now. Missing, not zero.", ar: "لم تُنفَّذ — أخذ عيّنات الإجابات غير متاح في هذا الفحص حاليًا. ناقصة وليست صفرًا." }, locale)}</p>}
          </div>
          <p className="text-xs text-[var(--muted)]">{r.note}</p>
          <div className="card p-4"><Link href={`${lp(locale)}/sign-up`} className="btn inline-flex">{t2({ en: "Start free (no card)", ar: "ابدأ مجانًا (بلا بطاقة)" }, locale)}</Link></div>
        </section>
      )}
    </div>
  );
}
