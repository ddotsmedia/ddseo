import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ActionButton, ApiForm } from "@/components/api-form";

type R = { verdict: string; reason?: string; effect?: number; range90?: [number | null, number | null]; forecast?: { expectedWithoutChange: number; actual: number }; units: { test: number; control: number }; note: string };
type E = { id: string; name: string; kind: string; metric: string; hypothesis: string | null; started_on: string; status: string; elapsedDays: number; result: R };

export default async function Experiments({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<E[]>(`/api/projects/${project}/experiments`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`);
  const verdict: Record<string, string> = { positive: T("Test group did better than control", "أداء مجموعة الاختبار أفضل من الضابطة"), negative: T("Test group did worse than control", "أداء مجموعة الاختبار أسوأ من الضابطة"), inconclusive: T("No clear difference", "لا فرق واضح"), too_early: T("Too early to tell", "مبكر للحكم"), not_enough_data: T("Not enough data", "بيانات غير كافية") };
  return (
    <section className="grid gap-4">
      <div><h1 className="text-2xl font-semibold">{T("Experiments", "التجارب")}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{T("Split a group of similar pages (or AI prompts) into test and control, make the change on the test group only, and compare. Results are evidence, not proof.", "قسّم مجموعة صفحات متشابهة (أو أسئلة ذكاء اصطناعي) إلى اختبار وضابطة، طبّق التغيير على الاختبار فقط، وقارن. النتائج أدلة وليست إثباتًا.")}</p></div>
      <div className="card"><ApiForm org={org} project={project} path="/api/projects/{project}/experiments" fields={[{ name: "name", label: T("Name", "الاسم"), required: true }, { name: "kind", label: T("Type: seo_page_group or aeo_geo_prompts", "النوع: seo_page_group أو aeo_geo_prompts"), required: true, placeholder: "seo_page_group" }, { name: "templateKey", label: T("Page group (template, e.g. /blog/*). Pages are split for you.", "مجموعة الصفحات (مثل /blog/*). تُقسَّم تلقائيًا.") }, { name: "startedOn", label: T("Date the change went live (YYYY-MM-DD)", "تاريخ بدء التغيير (YYYY-MM-DD)"), required: true }, { name: "hypothesis", label: T("What do you expect?", "ماذا تتوقع؟") }]} button={T("Start experiment", "ابدأ التجربة")} ok={T("Started.", "بدأت.")} /></div>
      {res.data.length === 0 ? <p className="text-sm text-[var(--muted)]">{T("No experiments yet.", "لا تجارب بعد.")}</p> : res.data.map((e) => (
        <div key={e.id} className="card grid gap-1 text-sm"><h2 className="font-medium">{e.name} <span className="text-xs text-[var(--muted)]">({e.metric === "gsc_clicks" ? T("search clicks", "نقرات البحث") : T("AI mention rate", "معدل الذكر في الذكاء الاصطناعي")} · {e.status})</span></h2>
          <p>{verdict[e.result.verdict] ?? e.result.verdict}{e.result.reason ? ` — ${e.result.reason}` : ""}</p>
          {e.result.effect !== undefined && <p>{T("Difference in growth", "الفرق في النمو")}: <b>{pct(e.result.effect)}</b> ({T("90% range", "نطاق 90%")} {pct(e.result.range90?.[0])} … {pct(e.result.range90?.[1])}) · {T("expected without the change", "المتوقع دون التغيير")} {Math.round(e.result.forecast!.expectedWithoutChange)} → {T("actual", "الفعلي")} {Math.round(e.result.forecast!.actual)}</p>}
          <p className="text-xs text-[var(--muted)]">{e.result.units.test} / {e.result.units.control} · {e.elapsedDays} {T("days", "يوم")} · {e.result.note}</p>
          {e.status === "running" && <div><ActionButton org={org} path={`/api/experiments/${e.id}/conclude`} label={T("Conclude", "أنهِ التجربة")} ghost /></div>}</div>))}
    </section>
  );
}
