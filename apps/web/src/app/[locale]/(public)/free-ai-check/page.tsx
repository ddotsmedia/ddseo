"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";

type R = { host: string; aiBots: { bot: string; status: string }[]; llmsTxt: string; structuredData: { types: string[]; organisation: boolean }; sitemapDeclared: boolean | null; answerSampling: { status: string; samples?: { prompt: string; mentioned: boolean; cited: boolean }[] }; note: string };

export default function FreeAiCheck() {
  const locale = useLocale();
  const [url, setUrl] = useState(""); const [brand, setBrand] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [r, setR] = useState<R | null>(null);
  const lock = useRef(false);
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
      <h1 className="text-3xl font-semibold">{t2({ en: "Free AI visibility check", ar: "فحص مجاني للظهور في الذكاء الاصطناعي" }, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2({ en: "Check whether AI crawlers can read your site and which AI-readiness signals are present. Add your brand to sample AI answers when that is available.", ar: "افحص هل تستطيع زواحف الذكاء قراءة موقعك وما إشارات الجاهزية الموجودة. أضف اسم علامتك لعيّنة من إجابات الذكاء عند توفرها." }, locale)}</p>
      <form onSubmit={go} className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="example.com" className="input min-w-0" aria-label="Website" />
        <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t2({ en: "Brand name (optional)", ar: "اسم العلامة (اختياري)" }, locale)} className="input min-w-0" aria-label="Brand" />
        <button type="submit" disabled={busy} className="btn">{busy ? "…" : t2({ en: "Check", ar: "افحص" }, locale)}</button>
      </form>
      {err && <p role="alert" className="mt-3 text-sm text-red-600">{err}</p>}
      {r && (
        <section className="mt-8 grid gap-5" data-testid="aicheck-result">
          <h2 className="text-xl font-semibold">{r.host}</h2>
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
          <div className="card p-4"><Link href={`/${locale}/request-licence`} className="btn inline-flex">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجانيًا" }, locale)}</Link></div>
        </section>
      )}
    </div>
  );
}
