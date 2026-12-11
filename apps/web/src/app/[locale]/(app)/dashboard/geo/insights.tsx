import { apiGet } from "@/lib/api";
import { t2 } from "@/lib/public-content";

type Ins = {
  answers: number;
  citationSources: Record<string, { domain: string; answers: number }[]>;
  citationGaps: { prompt: string; citedCompetitors: string[] }[];
  journey: Record<"awareness" | "consideration" | "decision", { prompts: number; mentioned: number; answers: number }> | null;
  factFlags: { answerId: string; prompt: string; surface: string; method: string; fact: string; claim: string; reason: string; expected: string }[] | null;
};
const TYPE: Record<string, { en: string; ar: string }> = { owned: { en: "Your site", ar: "موقعك" }, competitor: { en: "Competitors", ar: "المنافسون" }, other: { en: "Other sources", ar: "مصادر أخرى" } };
const STAGE: Record<string, { en: string; ar: string }> = { awareness: { en: "Awareness", ar: "الوعي" }, consideration: { en: "Consideration", ar: "المقارنة" }, decision: { en: "Decision", ar: "القرار" } };
const REASON: Record<string, { en: string; ar: string }> = { price_mismatch: { en: "Price differs from your confirmed price", ar: "السعر يختلف عن السعر المؤكد" }, location_unknown: { en: "Location not in your confirmed list", ar: "الموقع ليس ضمن القائمة المؤكدة" }, contact_mismatch: { en: "Contact differs from your confirmed contact", ar: "بيانات التواصل تختلف عن المؤكدة" } };

/** Insights derived from stored AI answers. Fact flags are candidates for analyst review, not verdicts. */
export async function Insights({ org, cohort, locale, only, open }: { org: string; cohort: string; locale: string; only?: ("sources" | "gaps" | "journey" | "facts")[]; open?: boolean }) {
  const r = await apiGet<Ins>(`/api/cohorts/${cohort}/insights`, org);
  if (!r.ok) return null;
  const d = r.data;
  if (d.answers === 0) return <p className="text-sm text-[var(--muted)]">{t2({ en: "No successful answers yet, so no insights. Missing, not zero.", ar: "لا توجد إجابات ناجحة بعد، لذا لا توجد رؤى. ناقصة وليست صفرًا." }, locale)}</p>;
  const types = Object.entries(d.citationSources);
  const show = (k: "sources" | "gaps" | "journey" | "facts") => !only || only.includes(k);
  return (
    <details open={open}>
      <summary className="cursor-pointer text-sm text-[var(--accent)]">{t2({ en: "Insights: sources, gaps, buyer journey, fact checks", ar: "الرؤى: المصادر والفجوات ورحلة المشتري وفحص الحقائق" }, locale)}</summary>
      <div className="mt-3 grid gap-5 text-sm">
        {show("sources") && <div><h3 className="font-medium">{t2({ en: "Who AI answers cite", ar: "من تستشهد به إجابات الذكاء" }, locale)}</h3>
          {types.length === 0 ? <p className="text-[var(--muted)]">{t2({ en: "No citations in these answers.", ar: "لا استشهادات في هذه الإجابات." }, locale)}</p> :
            <ul className="mt-1 grid gap-1">{types.map(([g, ds]) => <li key={g}><span className="font-medium">{t2(TYPE[g] ?? { en: g, ar: g }, locale)}:</span> {ds.slice(0, 6).map((x) => `${x.domain} (${x.answers})`).join(", ")}</li>)}</ul>}</div>}
        {show("gaps") && <div><h3 className="font-medium">{t2({ en: "Citation gaps — competitors cited, you are not", ar: "فجوات الاستشهاد — يُستشهد بالمنافسين ولا بك" }, locale)}</h3>
          {d.citationGaps.length === 0 ? <p className="text-[var(--muted)]">{t2({ en: "None found.", ar: "لا توجد." }, locale)}</p> :
            <ul className="mt-1 grid gap-1">{d.citationGaps.slice(0, 10).map((g) => <li key={g.prompt}>“{g.prompt}” → {g.citedCompetitors.join(", ")}</li>)}</ul>}</div>}
        {show("journey") && d.journey && <div><h3 className="font-medium">{t2({ en: "Buyer journey coverage", ar: "تغطية رحلة المشتري" }, locale)}</h3>
          <ul className="mt-1 flex flex-wrap gap-3">{Object.entries(d.journey).map(([s, v]) => <li key={s} className="card px-3 py-1.5">{t2(STAGE[s]!, locale)}: {v.answers === 0 ? "—" : `${v.mentioned}/${v.answers}`} <span className="text-xs text-[var(--muted)]">({v.prompts} {t2({ en: "prompts", ar: "سؤال" }, locale)})</span></li>)}</ul></div>}
        {show("facts") && <div><h3 className="font-medium">{t2({ en: "Fact checks (candidates for review)", ar: "فحص الحقائق (مرشّحة للمراجعة)" }, locale)}</h3>
          {d.factFlags === null ? <p className="text-[var(--muted)]">{t2({ en: "Add your confirmed brand facts to check answers against them.", ar: "أضف حقائق علامتك المؤكدة لفحص الإجابات مقابلها." }, locale)}</p>
            : d.factFlags.length === 0 ? <p className="text-[var(--muted)]">{t2({ en: "No conflicts found.", ar: "لا تعارضات." }, locale)}</p>
            : <ul className="mt-1 grid gap-1">{d.factFlags.slice(0, 15).map((f, i) => <li key={i}>{t2(REASON[f.reason] ?? { en: f.reason, ar: f.reason }, locale)}: “{f.claim}” — {t2({ en: "expected", ar: "المتوقع" }, locale)} {f.expected} <span className="text-xs text-[var(--muted)]">({f.surface}, “{f.prompt}”)</span></li>)}</ul>}</div>}
      </div>
    </details>
  );
}
