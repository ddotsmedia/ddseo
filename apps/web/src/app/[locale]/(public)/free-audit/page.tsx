"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";
import { ClientAuditView, type AuditData } from "@/components/audit-view";

type Result = { host: string; pagesCrawled: number; limit: number; partial: boolean; findingsBySeverity: Record<string, number>; totalFindings: number; topFindings: { id: string; title: string; severity: string; affectedUrls: number; recommendation: string }[]; aiBots: { bot: string; status: string }[]; llmsTxt: string; audit?: { en: AuditData; ar: AuditData } };

export default function FreeAudit() {
  const locale = useLocale();
  const [url, setUrl] = useState("");
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function poll(id: string) {
    const r = await pub(`/api/public/audit/${id}`, undefined, "GET");
    if (!r.ok) { setErr(r.error ?? null); setState("idle"); busy.current = false; return; }
    if (r.data.status === "running") { timer.current = setTimeout(() => poll(id), 1500); return; }
    busy.current = false;
    if (r.data.status === "done") { setRes(r.data.result); setState("done"); } else { setErr(r.data.error ?? "The audit could not be completed."); setState("idle"); }
  }
  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true; setErr(null); setRes(null); setState("running");
    const r = await pub("/api/public/audit", { url });
    if (!r.ok) { setErr(r.error ?? null); setState("idle"); busy.current = false; return; }
    poll(r.data.id);
  }
  const sevLabel: Record<string, { en: string; ar: string }> = { critical: { en: "Critical", ar: "حرجة" }, high: { en: "High", ar: "عالية" }, medium: { en: "Medium", ar: "متوسطة" }, low: { en: "Low", ar: "منخفضة" } };
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-semibold">{t2({ en: "Free 50-page audit", ar: "فحص مجاني لـ 50 صفحة" }, locale)}</h1>
      <p className="mt-2 text-[var(--muted)]">{t2({ en: "Enter your website. We crawl up to 50 pages, politely, and show the top issues. Nothing is stored. Only audit sites you own or may audit.", ar: "أدخل موقعك. نزحف حتى 50 صفحة بأدب ونعرض أهم المشكلات. لا نخزّن شيئًا. افحص فقط المواقع التي تملكها أو مصرّح لك بفحصها." }, locale)}</p>
      <form onSubmit={start} className="mt-5 flex flex-wrap gap-2">
        <input name="url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="example.com" className="input min-w-0 flex-1" aria-label="Website" />
        <button type="submit" disabled={state === "running"} className="btn">{state === "running" ? t2({ en: "Auditing…", ar: "جارٍ الفحص…" }, locale) : t2({ en: "Run audit", ar: "ابدأ الفحص" }, locale)}</button>
      </form>
      {err && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{err}</p>}
      {state === "running" && <p className="mt-4 text-sm text-[var(--muted)]">{t2({ en: "This takes up to a couple of minutes.", ar: "يستغرق ذلك حتى دقيقتين." }, locale)}</p>}
      {res && (
        <section className="mt-8 grid gap-6" data-testid="audit-result">
          <div>
            <h2 className="text-xl font-semibold">{res.host}</h2>
            <p className="text-sm text-[var(--muted)]">{t2({ en: `${res.pagesCrawled} pages checked (limit ${res.limit})${res.partial ? " — stopped early" : ""}. ${res.totalFindings} findings.`, ar: `تم فحص ${res.pagesCrawled} صفحة (الحد ${res.limit})${res.partial ? " — توقف مبكرًا" : ""}. ${res.totalFindings} ملاحظة.` }, locale)}</p>
            <ul className="mt-3 flex flex-wrap gap-3 text-sm">{Object.entries(res.findingsBySeverity).map(([k, v]) => <li key={k} className="card px-3 py-1">{t2(sevLabel[k]!, locale)}: {v}</li>)}</ul>
          </div>
          {res.audit && <div><h3 className="mb-2 font-medium">{t2({ en: "Your audit in 6 steps", ar: "تدقيقك في 6 خطوات" }, locale)}</h3><ClientAuditView locale={locale} audit={res.audit[locale === "ar" ? "ar" : "en"]} print={false} /></div>}
          <div>
            <h3 className="font-medium">{t2({ en: "Top issues", ar: "أهم المشكلات" }, locale)}</h3>
            <ul className="mt-2 grid gap-3">{res.topFindings.map((f) => (
              <li key={f.id} className="card p-3"><p className="font-medium">{f.title} <span className="text-xs text-[var(--muted)]">· {t2(sevLabel[f.severity]!, locale)} · {f.affectedUrls} {t2({ en: "URLs", ar: "رابط" }, locale)}</span></p><p className="mt-1 text-sm text-[var(--muted)]">{f.recommendation}</p></li>
            ))}</ul>
          </div>
          <div>
            <h3 className="font-medium">{t2({ en: "AI crawler access (robots.txt)", ar: "وصول زواحف الذكاء (robots.txt)" }, locale)}</h3>
            <ul className="mt-2 flex flex-wrap gap-2 text-sm">{res.aiBots.map((b) => <li key={b.bot} className="card px-3 py-1">{b.bot}: {b.status}</li>)}</ul>
          </div>
          <div className="card p-4">
            <p className="font-medium">{t2({ en: "Want the full picture — rankings, AI visibility, fixes and re-checks?", ar: "تريد الصورة الكاملة — الترتيب والظهور في الذكاء والإصلاحات وإعادة الفحص؟" }, locale)}</p>
            <Link href={`${lp(locale)}/sign-up`} className="btn mt-3 inline-flex">{t2({ en: "Start free (no card)", ar: "ابدأ مجانًا (بلا بطاقة)" }, locale)}</Link>
          </div>
        </section>
      )}
    </div>
  );
}
