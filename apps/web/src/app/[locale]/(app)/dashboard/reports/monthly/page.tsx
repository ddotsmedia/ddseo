import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { GenerateButton } from "./generate-button";

type Metric = { id: string; label: string; value: number | null; previous: number | null; unit: "count" | "ratio"; infoClass: string; source: string; denominator?: number | null };
type Pillar = { key: string; title: string; metrics: Metric[] };
type Res = { month: string; stored: boolean; report: { version: string; pillars: Pillar[]; context?: Pillar; delivery?: Pillar } | null; summary: { generatedBy: "template" | "llm"; model: string | null; claims: { text: string; metricIds: string[] }[]; dropped: number } | null };

const AR: Record<string, string> = { win_search: "اكسب البحث", map_prompts: "ارسم خريطة الأسئلة", answer_clearly: "أجب بوضوح", prove_expertise: "أثبت خبرتك", earn_mentions: "اكسب الإشارات", context: "الزيارات والتحويلات (سياق)", delivery: "العمل المنجز" };
const HELP: Record<string, [string, string]> = {
  win_search: ["Clicks, impressions, average position, top-3 and top-10 keywords, and bottom-of-funnel page gaps.", "النقرات والظهور ومتوسط المركز وكلمات المراكز 3 و10 وفجوات صفحات أسفل القمع."],
  map_prompts: ["Prompts you track versus research candidates, buyer-journey coverage and AI search volume (estimate).", "الأسئلة التي تتتبعها مقابل المرشحة وتغطية رحلة المشتري وحجم البحث بالذكاء الاصطناعي (تقدير)."],
  answer_clearly: ["Question headings, short answers, summaries, HTML tables, visible dates, valid schema and answer-box visibility.", "عناوين الأسئلة والإجابات القصيرة والملخصات والجداول والتواريخ والبيانات المنظّمة وظهور صناديق الإجابة."],
  prove_expertise: ["Authors, about/contact pages, organisation markup, original data, case studies and brand-fact accuracy.", "المؤلفون وصفحات من نحن واتصل بنا وبيانات المنظمة والبيانات الأصلية ودراسات الحالة ودقة حقائق العلامة."],
  earn_mentions: ["Mentions and citations per AI surface, your share of cited sources, new and lost referring domains, unlinked mentions.", "الذكر والاقتباس لكل واجهة وحصتك من المصادر والمواقع المُحيلة الجديدة والمفقودة والإشارات غير المرتبطة."],
  context: ["Context for the journey view. Not one of the five pillars.", "سياق لعرض الرحلة. ليس من المحاور الخمسة."],
};
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

export default async function MonthlyReport({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : lastMonth();
  const res = await apiGet<Res>(`/api/projects/${project}/monthly-report?month=${month}`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const r = res.data;
  const show = (m: Metric, v: number | null) => v === null ? "—" : m.unit === "ratio" ? `${(Math.round(v * 1000) / 10).toLocaleString(locale)}%` : v.toLocaleString(locale);
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{ar ? "التقرير الشهري" : "Monthly report"} · {month}</h1>
          <form className="mt-2 flex items-center gap-2 print:hidden"><label className="text-sm" htmlFor="month">{ar ? "الشهر" : "Month"}</label><input id="month" name="month" type="month" defaultValue={month} className="input" /><button className="btn btn-ghost">{ar ? "عرض" : "Show"}</button></form>
        </div>
        <GenerateButton org={org} project={project} month={month} ar={ar} />
      </div>
      {!r.report || !r.summary ? <p className="text-sm text-[var(--muted)]">{ar ? "لم يُنشأ تقرير لهذا الشهر بعد." : "No report has been generated for this month yet."}</p> : (<>
        <div className="card">
          <h2 className="mb-1 font-medium">{ar ? "ملخص الشهر" : "Summary"}</h2>
          <p className="mb-2 text-xs text-[var(--muted)]">{r.summary.generatedBy === "llm" ? (ar ? "كتبه الذكاء الاصطناعي من الأرقام أدناه فقط. كل جملة مرتبطة بمقاييسها." : `Written by AI (${r.summary.model}) from the numbers below only. Each sentence links to its metrics.`) : (ar ? "ملخص آلي من الأرقام أدناه." : "Automatic summary built from the numbers below.")}</p>
          <ul className="grid gap-1.5 text-sm">{r.summary.claims.map((c, i) => (
            <li key={i}>{c.text} <span className="text-xs text-[var(--muted)]">{c.metricIds.map((id) => <a key={id} href={`#m-${id}`} className="ms-1 underline">{id}</a>)}</span></li>
          ))}</ul>
        </div>
        {!r.report.context && <p role="note" className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{ar ? "أُنشئ هذا التقرير بصيغة قديمة. اضغط «إنشاء / تحديث التقرير» لعرضه بالمحاور الخمسة." : "This report was made in an older format. Click “Generate / refresh report” to see it in the five pillars."}</p>}
        {[...r.report.pillars, ...(r.report.context ? [r.report.context] : []), ...(r.report.delivery ? [r.report.delivery] : [])].map((p) => (
          <div key={p.key} className={"card" + (p.key === "delivery" || p.key === "context" ? " border-dashed" : "")}>
            <h2 className="font-medium">{ar ? AR[p.key] ?? p.title : p.title}</h2>
            {HELP[p.key] && <p className="mb-2 text-xs text-[var(--muted)]">{HELP[p.key]![ar ? 1 : 0]}</p>}
            <table className="w-full text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1 text-start">{ar ? "المقياس" : "Metric"}</th><th className="py-1 text-start">{ar ? "هذا الشهر" : "This month"}</th><th className="py-1 text-start">{ar ? "الشهر السابق" : "Last month"}</th><th className="py-1 text-start">{ar ? "المصدر" : "Source"}</th></tr></thead>
              <tbody>{p.metrics.map((m) => (
                <tr key={m.id} id={`m-${m.id}`} className="border-b border-[var(--border)] target:bg-[var(--surface)]"><td className="py-1.5">{m.label}</td><td>{show(m, m.value)}{m.denominator ? <span className="text-xs text-[var(--muted)]"> / {m.denominator}</span> : null}</td><td>{show(m, m.previous)}</td><td className="text-xs text-[var(--muted)]">{m.source}</td></tr>
              ))}</tbody></table>
          </div>
        ))}
        <p className="text-xs text-[var(--muted)]">{ar ? "«—» تعني لا توجد بيانات (وليست صفرًا). الأرقام ارتباطات وليست أسبابًا مثبتة." : "“—” means no data (not zero). Figures show association over time, not proven cause."}</p>
      </>)}
    </section>
  );
}
