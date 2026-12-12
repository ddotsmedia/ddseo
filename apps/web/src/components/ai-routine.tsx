"use client";
import { useState } from "react";
import { post, put } from "@/lib/client";
import { bi } from "@/lib/bi";

export type RoutineItem = { key: string; period: "weekly" | "monthly" | "quarterly"; en: string; ar: string; href: string; auto: boolean; windowDays: number; state: "auto" | "marked" | "open"; at: string | null };
export type Check = { id: string; kind: string; checkedOn: string; status: string; note: string };
export type Crawl = { search: { verdict: string; blocked: string[]; checked: number; of: number }; training: { verdict: string; blocked: string[]; checked: number; of: number }; checkedAt: string | null };
export type Clarity = { hasFacts: boolean; answersChecked: number; models: { surface: string; model: string | null; observedAt: string; nameCorrect: string; categoryMatch: string; sources: string[]; factFlags: { claim: string; reason: string; expected: string }[]; evidence: string | null }[] };
export type Concepts = { hasFacts: boolean; answersChecked: number; concepts: { concept: string; status: string; brandModels: string[]; competitorsLinked: string[]; evidence: { surface: string; model: string | null; observedAt: string; sentence: string }[] }[]; corrections: { id: string; kind: string; en: string; ar: string; evidence: string[] }[] };
export interface RoutineData { items: RoutineItem[]; checks: Check[] }

const SURFACE: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", claude: "Claude", perplexity: "Perplexity", google_ai_mode: "Google AI Mode" };
const KIND = { manual_action: ["Manual action", "إجراء يدوي"], security_issue: ["Security issue", "مشكلة أمان"], sitemap_review: ["Sitemap review", "مراجعة خريطة الموقع"], discover_review: ["Discover review", "مراجعة Discover"] } as const;
const STATUS = { none: ["None found", "لا يوجد"], action_needed: ["Action needed", "يلزم إجراء"], resolved: ["Resolved", "تم الحل"] } as const;
const PERIOD = { weekly: ["Weekly", "أسبوعيًا"], monthly: ["Monthly", "شهريًا"], quarterly: ["Quarterly", "ربع سنويًا"] } as const;

/** AI search routine: checklist (auto-ticked from observed data, manual ticks labelled), crawler access split, brand clarity per model, owner-dated Search Console checks. */
export function AiRoutine({ org, project, locale, routine, crawl, clarity, concepts, canWrite }: { org: string; project: string; locale: string; routine: RoutineData; crawl: Crawl; clarity: Clarity; concepts: Concepts | null; canWrite: boolean }) {
  const x = bi(locale);
  const [items, setItems] = useState(routine.items);
  const [checks, setChecks] = useState(routine.checks);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ kind: "manual_action", checkedOn: new Date().toISOString().slice(0, 10), status: "none", note: "" });
  const base = `/api/projects/${project}`;
  const stateLabel = (it: RoutineItem) => it.state === "auto" ? x("Done (from your data)", "تم (من بياناتك)") + (it.at ? ` · ${it.at.slice(0, 10)}` : "") : it.state === "marked" ? x("Marked by you", "حدّدته بنفسك") : x("Open", "مفتوح");

  async function toggle(it: RoutineItem) {
    const r = await put(`${base}/ai-routine/ticks/${it.key}`, org, { ticked: it.state !== "marked" });
    if (r.ok) setItems((xs) => xs.map((i) => (i.key === it.key ? { ...i, state: r.data?.state ?? "open", at: null } : i))); else setMsg(r.error ?? "Could not save.");
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await post(`${base}/search-console/checks`, org, form);
    if (r.ok) { setChecks((c) => [r.data, ...c]); setForm({ ...form, note: "" }); setMsg(x("Saved with today's date.", "تم الحفظ.")); } else setMsg(r.error ?? "Could not save.");
  }
  const crawlText = (c: Crawl["search"] | Crawl["training"], kind: "search" | "training") => {
    if (c.verdict === "no_data") return x("Not checked yet. A crawl reads robots.txt.", "لم يُفحص بعد. يقرأ الزحف ملف robots.txt.");
    if (kind === "search") return c.verdict === "all_allowed" ? x("AI search can read your site.", "يمكن لبحث الذكاء الاصطناعي قراءة موقعك.") : c.verdict === "all_blocked" ? x("AI search cannot read your site.", "لا يستطيع بحث الذكاء الاصطناعي قراءة موقعك.") : x("AI search can read your site through some bots only.", "يقرأ بحث الذكاء الاصطناعي موقعك عبر بعض الزواحف فقط.");
    return c.verdict === "all_blocked" ? x("Training is blocked. This is a valid choice: AI models will not use your pages to train, and AI search can still show you.", "التدريب محظور. هذا خيار صحيح: لن تستخدم نماذج الذكاء الاصطناعي صفحاتك للتدريب، ويمكن لبحث الذكاء الاصطناعي عرضك.") : c.verdict === "all_allowed" ? x("Training is allowed.", "التدريب مسموح.") : x("Some training bots are blocked.", "بعض زواحف التدريب محظورة.");
  };
  const groups: ("weekly" | "monthly" | "quarterly")[] = ["weekly", "monthly", "quarterly"];
  const cardCls = "card grid gap-2";
  return (
    <div className="grid gap-4">
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <section className={cardCls} data-testid="routine">
        <h2 className="font-semibold">{x("Routine checklist", "قائمة المهام الدورية")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Items are ticked automatically only when DDSEO has observed the work. You can mark the others yourself.", "تُعلَّم البنود تلقائيًا فقط عندما يرصد DDSEO العمل. يمكنك تحديد البنود الأخرى بنفسك.")}</p>
        {groups.map((g) => (
          <div key={g} className="grid gap-1">
            <h3 className="text-sm font-medium">{x(PERIOD[g][0], PERIOD[g][1])}</h3>
            <ul className="grid gap-1 text-sm">
              {items.filter((i) => i.period === g).map((it) => (
                <li key={it.key} className="flex flex-wrap items-center gap-2" data-testid={`routine-${it.key}`}>
                  <span className="min-w-0 flex-1"><a className="underline" href={it.href.startsWith("/ai-routine") ? it.href : `${locale === "ar" ? "/ar" : ""}/dashboard${it.href}`}>{x(it.en, it.ar)}</a></span>
                  <span className="chip chip-neutral">{stateLabel(it)}</span>
                  {!it.auto && canWrite && <button className="btn btn-ghost" onClick={() => toggle(it)}>{it.state === "marked" ? x("Unmark", "إلغاء التحديد") : x("Mark done", "حدّد كمنجز")}</button>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section id="crawlers" className={cardCls} data-testid="crawlers">
        <h2 className="font-semibold">{x("AI crawler access", "وصول زواحف الذكاء الاصطناعي")}</h2>
        <p className="text-sm"><strong>{x("AI search:", "بحث الذكاء الاصطناعي:")}</strong> {crawlText(crawl.search, "search")}{crawl.search.blocked.length > 0 && ` ${x("Blocked:", "محظور:")} ${crawl.search.blocked.join(", ")}`}</p>
        <p className="text-sm"><strong>{x("Training:", "التدريب:")}</strong> {crawlText(crawl.training, "training")}{crawl.training.blocked.length > 0 && ` ${x("Blocked:", "محظور:")} ${crawl.training.blocked.join(", ")}`}</p>
        <p className="text-xs text-[var(--muted)]">{x("Evidence, not proof: robots.txt says what is allowed. It does not prove what each crawler does. Checked at the last crawl", "دليل وليس إثباتًا: يوضح ملف robots.txt ما هو مسموح. لا يثبت ما يفعله كل زاحف. آخر فحص عند آخر زحف")}{crawl.checkedAt ? ` · ${crawl.checkedAt.slice(0, 10)}` : ""}.</p>
      </section>

      <section id="brand-clarity" className={cardCls} data-testid="brand-clarity">
        <h2 className="font-semibold">{x("Brand clarity per AI model", "وضوح العلامة لكل نموذج ذكاء اصطناعي")}</h2>
        <p className="text-xs text-[var(--muted)]">{x("Generated check of the latest stored answers (last 30 days). Read the answer yourself before you act. No overall score.", "فحص مُولَّد لآخر الإجابات المحفوظة (آخر 30 يومًا). اقرأ الإجابة بنفسك قبل التصرف. لا توجد درجة إجمالية.")}</p>
        {!clarity.hasFacts && <p className="text-sm">{x("Add your brand facts first (Brand page), so names and services can be checked.", "أضف حقائق علامتك أولًا (صفحة العلامة) حتى يمكن فحص الأسماء والخدمات.")}</p>}
        {clarity.hasFacts && clarity.models.length === 0 && <p className="text-sm">{x("No AI answers from the last 30 days yet. Run your AI questions first.", "لا توجد إجابات من آخر 30 يومًا بعد. شغّل أسئلة الذكاء الاصطناعي أولًا.")}</p>}
        {clarity.models.map((m) => (
          <div key={`${m.surface}-${m.model}`} className="grid gap-1 border-t border-[var(--border)] pt-2 text-sm" data-testid="clarity-row">
            <strong>{SURFACE[m.surface] ?? m.surface}{m.model ? ` · ${m.model}` : ""}</strong>
            <span>{x("Name", "الاسم")}: {m.nameCorrect === "yes" ? x("Mentioned correctly", "مذكور بشكل صحيح") : m.nameCorrect === "not_mentioned" ? x("Not mentioned", "غير مذكور") : x("No data", "لا توجد بيانات")}</span>
            <span>{x("Services named", "الخدمات المذكورة")}: {m.categoryMatch === "yes" ? x("Match your services", "تطابق خدماتك") : m.categoryMatch === "no" ? x("Do not match your services", "لا تطابق خدماتك") : x("Not checked", "لم يُفحص")}</span>
            <span>{x("Sources", "المصادر")}: {m.sources.length ? m.sources.join(", ") : x("None cited", "لا مصادر")}</span>
            {m.factFlags.map((f, i) => <span key={i} className="text-[var(--danger)]">{x("Possible wrong fact", "حقيقة محتملة خاطئة")}: “{f.claim}” ({f.reason.replace(/_/g, " ")}; {x("expected", "المتوقع")} {f.expected})</span>)}
            {m.evidence && <blockquote className="text-xs text-[var(--muted)]">“{m.evidence}”</blockquote>}
          </div>
        ))}
      </section>

      <section id="concepts" className={cardCls} data-testid="concepts">
        <h2 className="font-semibold">{x("Concept gaps and corrections", "فجوات المفاهيم والتصحيحات")}</h2>
        <p className="text-xs text-[var(--muted)]">{x("Generated from the latest stored answers (last 30 days). Concepts are your services from the brand facts sheet. No score; read the evidence before you act.", "مُولَّد من آخر الإجابات المحفوظة (آخر 30 يومًا). المفاهيم هي خدماتك من ورقة حقائق العلامة. بلا درجة؛ اقرأ الدليل قبل أن تتصرف.")}</p>
        {!concepts?.hasFacts && <p className="text-sm">{x("Add your brand facts first (services are the concepts checked).", "أضف حقائق علامتك أولًا (الخدمات هي المفاهيم التي تُفحص).")}</p>}
        {concepts?.hasFacts && concepts.concepts.map((c) => (
          <div key={c.concept} className="grid gap-1 border-t border-[var(--border)] pt-2 text-sm" data-testid="concept-row">
            <strong>{c.concept}</strong>
            <span>{c.status === "linked" ? x("Linked to your brand by", "مرتبط بعلامتك في") + " " + c.brandModels.join(", ") : c.status === "gap" ? x("Not linked to you; linked to", "غير مرتبط بك؛ مرتبط بـ") + " " + c.competitorsLinked.join(", ") : c.status === "not_seen" ? x("Not seen in answers", "غير ظاهر في الإجابات") : x("No data", "لا توجد بيانات")}</span>
            {c.evidence[0] && <blockquote className="text-xs text-[var(--muted)]">“{c.evidence[0].sentence}”</blockquote>}
          </div>
        ))}
        {concepts?.hasFacts && concepts.corrections.length > 0 && <>
          <h3 className="text-sm font-medium">{x("Correction checklist", "قائمة التصحيح")}</h3>
          <ul className="grid list-disc gap-1 ps-5 text-sm" data-testid="corrections">
            {concepts.corrections.map((a) => <li key={a.id}>{x(a.en, a.ar)}<span className="block text-xs text-[var(--muted)]">{a.evidence[0]}</span></li>)}
          </ul>
        </>}
      </section>

      <section id="search-console" className={cardCls} data-testid="search-console">
        <h2 className="font-semibold">{x("Search Console checks (owner-dated)", "فحوصات Search Console (بتاريخ المالك)")}</h2>
        <p className="text-xs text-[var(--muted)]">{x("Search Console has no API for manual actions, security issues or Discover. Enter what you saw and the date you checked. DDSEO does not fetch these.", "لا توجد واجهة برمجية في Search Console للإجراءات اليدوية ومشكلات الأمان وDiscover. أدخل ما رأيته وتاريخ الفحص. لا يجلبها DDSEO.")}</p>
        {canWrite && (
          <form onSubmit={save} className="grid gap-2 text-sm sm:grid-cols-2">
            <label className="grid gap-1">{x("Check", "الفحص")}<select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{x(v[0], v[1])}</option>)}</select></label>
            <label className="grid gap-1">{x("Date checked", "تاريخ الفحص")}<input type="date" className="input" value={form.checkedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, checkedOn: e.target.value })} /></label>
            <label className="grid gap-1">{x("Result", "النتيجة")}<select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{x(v[0], v[1])}</option>)}</select></label>
            <label className="grid gap-1">{x("Note", "ملاحظة")}<input className="input" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
            <button className="btn w-fit" type="submit">{x("Save check", "حفظ الفحص")}</button>
          </form>
        )}
        <ul className="grid gap-1 text-sm">
          {checks.map((c) => <li key={c.id}>{c.checkedOn} · {x(KIND[c.kind as keyof typeof KIND]?.[0] ?? c.kind, KIND[c.kind as keyof typeof KIND]?.[1] ?? c.kind)} · {x(STATUS[c.status as keyof typeof STATUS]?.[0] ?? c.status, STATUS[c.status as keyof typeof STATUS]?.[1] ?? c.status)}{c.note ? ` — ${c.note}` : ""}</li>)}
          {checks.length === 0 && <li className="text-[var(--muted)]">{x("No checks entered yet.", "لم تُدخل فحوصات بعد.")}</li>}
        </ul>
      </section>
    </div>
  );
}
