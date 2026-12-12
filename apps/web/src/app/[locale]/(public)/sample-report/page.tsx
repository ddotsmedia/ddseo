import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { SAMPLE_REPORT as R } from "@/lib/site-content2";
import { DRAFT_NOTE } from "@/lib/site-content";
import { PageTitle, SampleBadge, StartCta } from "@/components/site-ui";

export const generateMetadata = seo("/sample-report", R.title, { en: "See what a DDSEO report looks like, with invented sample data.", ar: "شاهد شكل تقرير DDSEO ببيانات تجريبية مختلقة." });

export default async function SampleReport({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <article className="max-w-3xl">
      <PageTitle locale={locale} h={t2(R.title, locale)} sub={t2(R.intro, locale)} />
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm"><SampleBadge locale={locale} /><span dir="ltr">{R.site}</span><span className="text-[var(--muted)]">· {t2(DRAFT_NOTE, locale)}</span></p>
      <div className="grid gap-4" data-testid="sample-report">
        {R.pillars.map((p) => (
          <section key={p.t.en} className="card overflow-x-auto p-0" role="region" tabIndex={0} aria-label={t2(p.t, locale)}>
            <h2 className="border-b border-[var(--border)] p-3 text-lg font-semibold">{t2(p.t, locale)}</h2>
            <table className="w-full min-w-[22rem] text-start text-sm"><tbody>
              {p.rows.map(([k, v, c]) => <tr key={k} className="border-b border-[var(--border)] last:border-0"><td className="p-3">{k}</td><td className="p-3 font-semibold" dir="ltr">{v}</td><td className="p-3 text-[var(--muted)]" dir="ltr">{c}</td></tr>)}
            </tbody></table>
          </section>
        ))}
        <section className="card p-4"><h2 className="text-lg font-semibold">{t2({ en: "Example finding", ar: "مثال على ملاحظة" }, locale)}</h2><p className="mt-1 text-sm">{t2(R.finding, locale)}</p></section>
      </div>
      <p className="mt-4 text-sm text-[var(--muted)]">{t2({ en: "Print this page (Ctrl or Cmd + P) to save it as a PDF. In your own workspace the report is exported as HTML or PDF with your real data.", ar: "اطبع هذه الصفحة (Ctrl أو Cmd + P) لحفظها PDF. وفي مساحة عملك يُصدَّر التقرير HTML أو PDF ببياناتك الحقيقية." }, locale)}</p>
      <StartCta locale={locale} />
    </article>
  );
}
