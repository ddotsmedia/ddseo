"use client";
import { bi } from "@/lib/bi";

export type AuditData = { steps: { key: string; status: "ok" | "issues" | "no_data"; issueCount: number; top: { severity: string; count: number; title: string; fix: string }[]; fix: string | null }[]; plan: { title: string; fix: string; count: number }[]; brand?: { name: string; logo: string | null; colour: string } | null };

/** The six-step audit layout. One component for the client-audit page, the free-audit result, the client share link and the white-label print page. */
export function ClientAuditView({ locale, audit, print = true }: { locale: string; audit: AuditData; print?: boolean }) {
  const x = bi(locale);
  const label: Record<string, { en: string; ar: string }> = {
    crawl: { en: "1 Crawl", ar: "1 الزحف" }, speed: { en: "2 Speed and mobile", ar: "2 السرعة والجوال" }, titles: { en: "3 Titles and headings", ar: "3 العناوين والترويسات" },
    content: { en: "4 Content gaps", ar: "4 فجوات المحتوى" }, links: { en: "5 Links and indexing", ar: "5 الروابط والفهرسة" }, plan: { en: "6 Action plan", ar: "6 خطة العمل" },
  };
  const statusText = (s: string) => (s === "ok" ? x("No issues found", "لا مشكلات") : s === "issues" ? x("Issues found", "مشكلات") : x("No data yet (not measured, not zero)", "لا بيانات بعد (لم تُقس، وليست صفراً)"));
  const b = audit.brand;
  return (
    <div className="grid gap-3" data-testid="client-audit">
      {b && <div className="flex items-center gap-3 border-b-4 pb-3" style={{ borderColor: b.colour }} data-testid="audit-brand">{b.logo && <img src={b.logo} alt="" className="max-h-12 max-w-[10rem]" />}<span className="text-lg font-semibold">{b.name}</span></div>}
      {audit.steps.map((s) => (
        <article key={s.key} className="card" data-testid="audit-step">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x(label[s.key]!.en, label[s.key]!.ar)}</h2><span className={`chip ${s.status === "ok" ? "chip-pass" : "chip-neutral"}`}>{statusText(s.status)}</span></div>
          {s.top.length > 0 && <ul className="mt-2 grid list-disc gap-0.5 ps-5 text-sm">{s.top.map((t) => <li key={t.title}>{t.title} ({t.count})</li>)}</ul>}
          {s.fix && <p className="mt-2 text-sm"><b>{x("Fix", "الإصلاح")}:</b> {s.fix}</p>}
        </article>
      ))}
      {print && <button type="button" className="btn btn-ghost w-fit" onClick={() => window.print()}>{x("Print or save as PDF", "طباعة أو حفظ PDF")}</button>}
    </div>
  );
}
