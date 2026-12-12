import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { lp } from "@/lib/paths";

type Item = { ruleId: string; title: string; severity: string; pages: number };
type Phase = { step: number; phase: "foundations" | "technical" | "answers" | "content"; why: string; rules: number; pages: number; items: Item[] };
type Roll = { series: { surface: string; method: string; days: { day: string; answers: number; mentionRate: number | null; citationRate: number | null }[] }[] | null };

export default async function Roadmap({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [rm, roll] = await Promise.all([apiGet<{ phases: Phase[] | null }>(`/api/projects/${project}/roadmap`, org), apiGet<Roll>(`/api/projects/${project}/ai-rolling?days=28`, org)]);
  if (!rm.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const TITLE: Record<string, [string, string]> = { foundations: ["1. Foundations: be crawlable and indexable", "1. الأساسيات: قابلية الزحف والفهرسة"], technical: ["2. Serious technical problems", "2. مشكلات تقنية جسيمة"], answers: ["3. Answer clearly: be easy to read and quote", "3. أجب بوضوح: سهولة القراءة والاقتباس"], content: ["4. Titles, descriptions, links and structure", "4. العناوين والأوصاف والروابط والبنية"] };
  const WHY: Record<string, string> = { foundations: T("If search engines and AI crawlers cannot fetch or index a page, nothing else you do to it can show up. Fix these first.", "إن لم تستطع محركات البحث وزواحف الذكاء الاصطناعي جلب الصفحة أو فهرستها فلن يظهر أي شيء آخر تفعله بها. أصلح هذه أولًا."), technical: T("Serious technical problems that hurt many pages. Fix them once crawling and indexing work.", "مشكلات تقنية جسيمة تضر بصفحات كثيرة. أصلحها بعد أن يعمل الزحف والفهرسة."), answers: T("Make pages easy to read and quote: clear text in the HTML, valid structured data, short direct answers.", "اجعل الصفحات سهلة القراءة والاقتباس: نص واضح في HTML وبيانات منظّمة صحيحة وإجابات قصيرة مباشرة."), content: T("Smaller improvements. Do these last or alongside other work.", "تحسينات أصغر. نفّذها أخيرًا أو بالتوازي.") };
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">{T("Roadmap and checklist", "خارطة الطريق وقائمة الفحص")}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">{T("What to fix, in the order that matters. No score: each step lists the rules and how many pages they affect.", "ما يجب إصلاحه بالترتيب المهم. بلا درجة: كل خطوة تعرض القواعد وعدد الصفحات المتأثرة.")}</p></div>
        <a className="btn" href={`${lp(locale)}/dashboard/roadmap/download`}>{T("Download technical checklist (CSV)", "نزّل قائمة الفحص التقنية (CSV)")}</a>
      </div>
      {rm.data.phases === null ? <p className="text-sm text-[var(--muted)]">{T("No completed crawl yet. Run a crawl from the Overview.", "لا زحف مكتمل بعد. شغّل زحفًا من النظرة العامة.")}</p> : rm.data.phases.map((p) => (
        <div key={p.phase} className="card"><h2 className="font-medium">{(TITLE[p.phase] ?? [p.phase, p.phase])[ar ? 1 : 0]} <span className="text-xs font-normal text-[var(--muted)]">· {p.rules} {T("rules", "قاعدة")} · {p.pages} {T("pages affected (a page can be counted under several rules)", "صفحة متأثرة (قد تُحسب الصفحة تحت أكثر من قاعدة)")}</span></h2>
          <p className="mb-2 text-xs text-[var(--muted)]">{WHY[p.phase]}</p>
          {p.items.length === 0 ? <p className="text-sm">{T("Nothing open here.", "لا شيء مفتوح هنا.")}</p> : <ul className="grid gap-0.5 text-sm">{p.items.map((i, ix) => <li key={`${i.ruleId}-${ix}`}><span className="text-xs uppercase text-[var(--muted)]">{i.severity}</span> {i.title} <span className="text-[var(--muted)]">· {i.pages} {T("pages", "صفحة")}</span></li>)}</ul>}</div>))}
      <div className="card"><h2 className="mb-1 font-medium">{T("AI mentions and citations, last 28 days", "الذكر والاقتباس في الذكاء الاصطناعي آخر 28 يومًا")}</h2>
        <p className="mb-2 text-xs text-[var(--muted)]">{T("One row per AI surface and method (chat interface and model API are never merged). A day with no answers is blank, not zero.", "صف لكل واجهة وطريقة (لا تُدمج واجهة الدردشة مع واجهة النموذج). اليوم بلا إجابات فارغ وليس صفرًا.")}</p>
        {!roll.ok || roll.data.series === null ? <p className="text-sm text-[var(--muted)]">{T("No collected answers yet.", "لا إجابات مجمّعة بعد.")}</p> : roll.data.series.map((s) => (
          <div key={s.surface + s.method} className="mb-2 text-sm"><h3 className="font-medium">{s.surface} · {s.method === "ai_interface" ? T("chat interface", "واجهة الدردشة") : T("model API", "واجهة النموذج")} <span className="text-xs font-normal text-[var(--muted)]">{T("mention", "ذكر")} {pct(avg(s.days.map((d) => d.mentionRate), s.days))} · {T("citation", "اقتباس")} {pct(avg(s.days.map((d) => d.citationRate), s.days))}</span></h3>
            <div className="mt-1 flex items-end gap-0.5" dir="ltr" style={{ height: 36 }} role="img" aria-label={s.surface}>{s.days.map((d) => <div key={d.day} title={`${d.day}: ${d.answers} ${T("answers", "إجابة")}, ${pct(d.mentionRate)}`} className={d.mentionRate === null ? "w-2 bg-[var(--border)]" : "w-2 bg-[var(--accent)]"} style={{ height: d.mentionRate === null ? 4 : Math.max(4, Math.round(d.mentionRate * 36)) }} />)}</div></div>))}</div>
    </section>
  );
}
function avg(rates: (number | null)[], days: { answers: number }[]) { let n = 0, s = 0; rates.forEach((r, i) => { if (r !== null) { n += days[i]!.answers; s += r * days[i]!.answers; } }); return n ? s / n : null; }
