import Link from "next/link";
import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { DEMO } from "@/lib/demo-content";
import { ASSISTANT_TEXT, TRUST_TICKS } from "@/lib/prefill";
import { PageTitle, SampleBadge } from "@/components/site-ui";
import { lp } from "@/lib/paths";

export const generateMetadata = seo("/demo", { en: "Live demo workspace", ar: "مساحة عمل تجريبية" }, { en: "Explore a DDSEO workspace with sample data. No sign-up.", ar: "استكشف مساحة عمل DDSEO ببيانات تجريبية. بلا تسجيل." });

/** Read-only demo workspace: sample data only, clearly badged, no sign-up. */
export default async function Demo({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const L = (en: string, ar: string) => (locale === "ar" ? ar : en);
  return (
    <article className="grid max-w-4xl gap-5" data-testid="demo-workspace">
      <PageTitle locale={locale} h={L("Live demo workspace", "مساحة عمل تجريبية")} sub={L("This is what your workspace looks like. Everything below is invented sample data for a fictional clinic.", "هكذا تبدو مساحة عملك. كل ما يلي بيانات تجريبية مختلقة لعيادة وهمية.")} />
      <p className="flex flex-wrap items-center gap-2 text-sm"><SampleBadge locale={locale} /><span dir="ltr">{DEMO.site}</span><span className="text-[var(--muted)]">· {L("read-only", "للقراءة فقط")}</span></p>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card"><h2 className="font-medium">{L("Do this next", "افعل هذا الآن")}</h2>
          <ol className="mt-2 grid gap-2 text-sm">{DEMO.doNext.map((d) => <li key={d.title.en} className="flex justify-between gap-3 border-b border-[var(--border)] pb-1 last:border-0"><span>{t2(d.title, locale)}</span><span className="text-[var(--muted)]">{t2(d.effort, locale)}</span></li>)}</ol></section>
        <section className="card"><h2 className="font-medium">{L("Your progress", "تقدمك")}</h2>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--border)]" role="progressbar" aria-label={L("Your progress", "تقدمك")} aria-valuenow={DEMO.progress} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-[var(--accent)]" style={{ width: `${DEMO.progress}%` }} /></div>
          <p className="mt-2 text-sm">{L(`${DEMO.progress}% of critical and high issues fixed`, `${DEMO.progress}% من المشكلات الحرجة والعالية تم إصلاحها`)}</p>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs">{DEMO.severity.map(([s, n]) => <li key={s} className="chip chip-neutral">{s}: {n}</li>)}</ul></section>
      </div>
      <section className="card" data-testid="demo-assistants"><h2 className="font-medium">{L("What each AI assistant says", "ماذا يقول كل مساعد ذكاء")}</h2>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{DEMO.assistants.map((a) => <li key={a.name} className="rounded-lg border border-[var(--border)] p-3"><div className="font-medium">{a.name}</div><div className="text-sm">{t2(ASSISTANT_TEXT[a.status]!, locale)}</div></li>)}</ul></section>
      <section className="card overflow-x-auto"><h2 className="font-medium">{L("Quick wins: keywords on page 2", "فرص سريعة: كلمات في الصفحة 2")}</h2>
        <table className="mt-2 w-full min-w-[20rem] text-start text-sm"><tbody>{DEMO.quickWins.map(([k, p, g]) => <tr key={k} className="border-b border-[var(--border)] last:border-0"><td className="py-1.5">{k}</td><td className="py-1.5" dir="ltr">#{p}</td><td className="py-1.5 text-[var(--muted)]" dir="ltr">{g}</td></tr>)}</tbody></table></section>
      <section className="card"><h2 className="font-medium">{L("Merge planner", "مخطط الدمج")}</h2>
        <p className="mt-2 text-sm">{L("Keep", "أبقِ")} <code dir="ltr">{DEMO.merge.keep}</code>; {L("merge", "وادمج")} {DEMO.merge.from.map((u) => <code key={u} dir="ltr" className="me-2">{u}</code>)}</p></section>
      <div className="card flex flex-wrap items-center gap-3 p-4"><Link href={`${lp(locale)}/sign-up`} className="btn">{L("Start free", "ابدأ مجانًا")}</Link><Link href={`${lp(locale)}/sample-report`} className="btn btn-ghost">{L("See a sample report", "شاهد تقريرًا نموذجيًا")}</Link>
        <ul className="flex flex-wrap gap-x-4 text-xs text-[var(--muted)]">{TRUST_TICKS.map((x) => <li key={x.en}>✓ {t2(x, locale)}</li>)}</ul></div>
    </article>
  );
}
