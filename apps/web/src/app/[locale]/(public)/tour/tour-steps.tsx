"use client";
import { useState } from "react";
import Link from "next/link";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

type L = { en: string; ar: string };
const STEPS: { title: L; text: L; mock: "check" | "fixes" | "guide" | "recheck" | "ai" }[] = [
  { title: { en: "1. Type your website", ar: "1. اكتب موقعك" }, text: { en: "One box. In about 30 seconds you get 5 plain answers about your site.", ar: "مربع واحد. خلال نحو 30 ثانية تحصل على 5 إجابات بسيطة عن موقعك." }, mock: "check" },
  { title: { en: "2. See what to fix first", ar: "2. اعرف ما تصلحه أولاً" }, text: { en: "A short list, most important first, each with the pages it affects.", ar: "قائمة قصيرة، الأهم أولاً، ومعها الصفحات المتأثرة." }, mock: "fixes" },
  { title: { en: "3. Follow a plain guide", ar: "3. اتبع دليلاً بسيطاً" }, text: { en: "Every problem has steps in simple words and code you can copy, with tips for WordPress and Shopify.", ar: "لكل مشكلة خطوات بكلمات بسيطة وكود يمكن نسخه، مع نصائح لووردبريس وشوبيفاي." }, mock: "guide" },
  { title: { en: "4. Re-check in one click", ar: "4. أعد الفحص بنقرة" }, text: { en: "Press “Mark as fixed”. We look at the page again and only close the problem if it is really fixed.", ar: "اضغط «تم الإصلاح». نفحص الصفحة من جديد ولا نغلق المشكلة إلا إذا أُصلحت فعلاً." }, mock: "recheck" },
  { title: { en: "5. See what AI says about you", ar: "5. اعرف ما يقوله الذكاء عنك" }, text: { en: "We ask AI assistants real questions and show whether they name you, with the answer as evidence.", ar: "نسأل مساعدات الذكاء أسئلة حقيقية ونعرض هل تذكرك، مع الإجابة كدليل." }, mock: "ai" },
];

function Mock({ kind, locale }: { kind: (typeof STEPS)[number]["mock"]; locale: string }) {
  const row = (a: string, b: string, c: string) => <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] py-2 text-sm last:border-0"><span>{a}</span><span className={`rounded-full px-2 py-0.5 text-xs ${c}`}>{b}</span></div>;
  const good = "bg-[var(--accent-tint)] text-[var(--accent)]", warn = "bg-[var(--warn-bg)] text-[var(--warn)]", bad = "bg-[var(--danger-bg)] text-[var(--danger)]";
  if (kind === "check") return <div><div className="flex gap-2"><div className="input flex-1 text-[var(--muted)]" dir="ltr">example.com</div><div className="btn">{t2({ en: "Free check", ar: "فحص مجاني" }, locale)}</div></div><div className="mt-3">{row(t2({ en: "Can Google find your home page?", ar: "هل يجد Google صفحتك؟" }, locale), "✓", good)}{row(t2({ en: "Can AI assistants read your site?", ar: "هل يقرأ الذكاء موقعك؟" }, locale), "!", warn)}{row(t2({ en: "Are your title and description good?", ar: "هل العنوان والوصف جيدان؟" }, locale), "✕", bad)}</div></div>;
  if (kind === "fixes") return <div>{row(t2({ en: "Pages without a title (12 pages)", ar: "صفحات بلا عنوان (12 صفحة)" }, locale), t2({ en: "High", ar: "عالية" }, locale), bad)}{row(t2({ en: "Images without a description (31)", ar: "صور بلا وصف (31)" }, locale), t2({ en: "Medium", ar: "متوسطة" }, locale), warn)}{row(t2({ en: "Slow pages on phones (4)", ar: "صفحات بطيئة على الهاتف (4)" }, locale), t2({ en: "Medium", ar: "متوسطة" }, locale), warn)}</div>;
  if (kind === "guide") return <div className="text-sm"><p className="font-medium">{t2({ en: "Add a title to your pages", ar: "أضف عنواناً لصفحاتك" }, locale)}</p><ol className="mt-1 list-decimal ps-5 text-[var(--muted)]"><li>{t2({ en: "Open the page in your editor.", ar: "افتح الصفحة في المحرر." }, locale)}</li><li>{t2({ en: "Paste this code inside the head.", ar: "الصق هذا الكود داخل الرأس." }, locale)}</li></ol><pre className="mt-2 overflow-x-auto rounded bg-[var(--background)] p-2 text-xs" dir="ltr">{"<title>Your page name | Your brand</title>"}</pre></div>;
  if (kind === "recheck") return <div>{row(t2({ en: "Pages without a title", ar: "صفحات بلا عنوان" }, locale), t2({ en: "Fixed and re-checked", ar: "أُصلحت وأعيد فحصها" }, locale), good)}<div className="mt-3 h-2 overflow-hidden rounded bg-[var(--background)]"><div className="h-2 w-2/5 bg-[var(--accent)]" /></div><p className="mt-1 text-xs text-[var(--muted)]">{t2({ en: "2 of 5 problems fixed", ar: "2 من 5 مشكلات أُصلحت" }, locale)}</p></div>;
  return <div>{row("ChatGPT", t2({ en: "Mentions you", ar: "يذكرك" }, locale), good)}{row("Gemini", t2({ en: "Not mentioned", ar: "لا يذكرك" }, locale), bad)}{row("Perplexity", t2({ en: "Not tested", ar: "لم يُختبر" }, locale), "bg-[var(--background)] text-[var(--muted)]")}</div>;
}

export function TourSteps({ locale }: { locale: string }) {
  const [i, setI] = useState(0);
  const s = STEPS[i]!;
  return (
    <div data-testid="tour">
      <div className="mb-3 flex gap-1" role="list" aria-label={t2({ en: "Tour steps", ar: "خطوات الجولة" }, locale)}>{STEPS.map((_, n) => <button key={n} type="button" role="listitem" aria-label={`${n + 1}`} aria-current={n === i ? "step" : undefined} onClick={() => setI(n)} className={`h-2 flex-1 rounded ${n <= i ? "bg-[var(--accent)]" : "bg-[var(--border)]"}`} />)}</div>
      <article className="card grid gap-3" aria-live="polite">
        <span className="w-fit rounded border border-[var(--warn)] px-2 py-0.5 text-xs text-[var(--warn)]">{t2({ en: "Sample data", ar: "بيانات تجريبية" }, locale)}</span>
        <h2 className="text-xl font-semibold" data-testid="tour-title">{t2(s.title, locale)}</h2>
        <p className="text-[var(--muted)]">{t2(s.text, locale)}</p>
        <div className="rounded-lg border border-[var(--border)] p-3"><Mock kind={s.mock} locale={locale} /></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn btn-ghost" disabled={i === 0} onClick={() => setI(i - 1)}>{t2({ en: "Back", ar: "السابق" }, locale)}</button>
          {i < STEPS.length - 1 ? <button type="button" className="btn" onClick={() => setI(i + 1)}>{t2({ en: "Next", ar: "التالي" }, locale)}</button> : <Link href={`${lp(locale)}/sign-up`} className="btn">{t2({ en: "Start free", ar: "ابدأ مجاناً" }, locale)}</Link>}
        </div>
      </article>
    </div>
  );
}
