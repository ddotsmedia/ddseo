"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { get, patch, post, put } from "@/lib/client";
import { downloadFile } from "./p2-misc";
import { toast } from "./toast";
import { MT } from "./metric-tip";

type X = ReturnType<typeof bi>;
const dash = "—";
const day = (s: string | null) => (s ? s.slice(0, 10) : dash);
const frac = (n: number, d: number) => (d ? `${n}/${d}` : dash);

/** Shared bits: info-class chip, empty state, CSV button (every table also gets the page-wide CSV button from TableCsv). */
export function Chip({ kind, x }: { kind: "observed" | "estimated" | "connected" | "generated"; x: X }) {
  const l = { observed: x("Observed", "مرصود"), estimated: x("Estimate", "تقدير"), connected: x("From your account", "من حسابك"), generated: x("Generated", "مولّد") }[kind];
  return <span className="rounded border border-[var(--border)] px-1.5 text-xs font-normal">{l}</span>;
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-[var(--muted)]" data-testid="empty-state">{children}</p>;
function Csv({ project, org, path, name, x }: { project: string; org: string; path: string; name: string; x: X }) {
  return <button type="button" className="btn btn-ghost text-xs" onClick={async () => { if (!(await downloadFile(`/api/projects/${project}/${path}`, org, name))) toast(x("Could not build the file.", "تعذّر إنشاء الملف."), "error"); }}>{x("Download CSV", "تنزيل CSV")}</button>;
}

/* ---------------- A1: AEO ---------------- */
export type Aeo = {
  evidence: { searchesChecked: number; searchesTracked: number };
  questions: { question: string; topic: string; sources: string[]; seenIn: number; ownAnswered: boolean | null; volume: number | null; impressions: number | null }[] | null;
  tree: { topic: string; keyword: string; questions: { question: string; answerDomains: string[]; ownCited: boolean | null }[] }[] | null;
  snippets: { opportunities: { topic: string; keyword: string; ownRank: number; snippetDomain: string; snippetUrl: string | null; observedAt: string | null }[]; owned: number; checked: number } | null;
  aio: { rows: { topic: string; keyword: string; shown: boolean; ownCited: boolean }[]; shown: number; citesYou: number; checked: number } | null;
  pages: { url: string; title: string | null; target: boolean; checks: { id: string; state: "pass" | "fail" | "unknown"; label: { en: string; ar: string }; fix: { en: string; ar: string } }[]; counts: { passed: number; failed: number; unknown: number } }[] | null;
};
const SRC: Record<string, { en: string; ar: string }> = { paa: { en: "People also ask", ar: "أسئلة يطرحها الناس" }, labs: { en: "Saved keyword ideas", ar: "أفكار كلمات محفوظة" }, gsc: { en: "Search Console", ar: "سيرش كونسول" } };
const yn = (v: boolean | null, x: X) => (v === null ? x("Unknown", "غير معروف") : v ? x("Yes", "نعم") : x("No", "لا"));

export function AeoView({ org, project, locale, data }: { org: string; project: string; locale: string; data: Aeo }) {
  const x = bi(locale), ar = locale === "ar";
  return (
    <div className="grid gap-4" data-testid="aeo">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><Chip kind="observed" x={x} /><span>{x(`Based on ${data.evidence.searchesChecked} of ${data.evidence.searchesTracked} tracked Google searches that were checked. A search that failed or has not run is left out, never counted as "no".`, `بناءً على ${data.evidence.searchesChecked} من ${data.evidence.searchesTracked} عملية بحث في جوجل تم فحصها. البحث الفاشل أو الذي لم يُفحص يُستبعد ولا يُحسب «لا».`)}</span></p>

      <div className="card overflow-x-auto" data-testid="aeo-questions">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x("Questions people ask", "الأسئلة التي يطرحها الناس")} <Chip kind="observed" x={x} /></h2>{data.questions && <Csv project={project} org={org} path="aeo?format=csv&table=questions" name="questions.csv" x={x} />}</div>
        {data.questions ? (
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Question", "السؤال")}</th><th className="p-2 text-start">{x("Topic", "الموضوع")}</th><th className="p-2 text-start">{x("Found in", "وُجد في")}</th><th className="p-2 text-start">{x("Seen in searches", "ظهر في عمليات بحث")}<MT k="seen_in_searches" l={locale} /></th><th className="p-2 text-start">{x("Does your site answer it?", "هل يجيب موقعك؟")}</th><th className="p-2 text-start">{x("Monthly searches (estimate)", "عمليات البحث الشهرية (تقدير)")}<MT k="monthly_searches" l={locale} /></th><th className="p-2 text-start">{x("Search Console views", "مرات الظهور في سيرش كونسول")}<MT k="search_console_views" l={locale} /></th></tr></thead>
            <tbody>{data.questions.slice(0, 200).map((q) => <tr key={q.question} className="border-b border-[var(--border)] align-top last:border-0"><td className="p-2">{q.question}</td><td className="p-2 text-xs">{q.topic || dash}</td><td className="p-2 text-xs">{q.sources.map((s) => SRC[s]?.[ar ? "ar" : "en"] ?? s).join(", ")}</td><td className="p-2">{q.seenIn || dash}</td><td className="p-2">{yn(q.ownAnswered, x)}</td><td className="p-2">{q.volume ?? dash}</td><td className="p-2">{q.impressions ?? dash}</td></tr>)}</tbody></table>
        ) : <Empty>{x("No questions yet. Track keywords and run a ranking check, connect Search Console, or save question ideas from the keyword explorer.", "لا توجد أسئلة بعد. تتبّع كلمات وشغّل فحص الترتيب، أو اربط سيرش كونسول، أو احفظ أسئلة من مستكشف الكلمات.")}</Empty>}
      </div>

      <div className="card" data-testid="paa-tree">
        <h2 className="mb-2 font-medium">{x("Question tree (People also ask)", "شجرة الأسئلة (أسئلة يطرحها الناس)")} <Chip kind="observed" x={x} /></h2>
        {data.tree && data.tree.length ? (
          <ul className="grid gap-2 text-sm">{data.tree.map((n) => (
            <li key={`${n.topic}|${n.keyword}`}><details><summary className="cursor-pointer"><b>{n.topic}</b> › {n.keyword} <span className="text-xs text-[var(--muted)]">({n.questions.length})</span></summary>
              <ul className="ms-5 mt-1 grid list-disc gap-1">{n.questions.map((q) => <li key={q.question}>{q.question} <span className="text-xs text-[var(--muted)]" dir="ltr">{q.answerDomains.length ? q.answerDomains.join(", ") : dash}</span> {q.ownCited ? <span className="text-xs text-[var(--accent)]">{x("you answer it", "أنت تجيب عنه")}</span> : null}</li>)}</ul></details></li>))}</ul>
        ) : <Empty>{x("No People-also-ask boxes seen in your checked searches yet.", "لم تُرصد صناديق «أسئلة يطرحها الناس» في عمليات البحث المفحوصة بعد.")}</Empty>}
      </div>

      <div className="card overflow-x-auto" data-testid="snippet-opps">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x("Featured snippet chances", "فرص المقتطف المميّز")} <Chip kind="observed" x={x} /></h2>{data.snippets && data.snippets.opportunities.length > 0 && <Csv project={project} org={org} path="aeo?format=csv&table=snippets" name="snippet-opportunities.csv" x={x} />}</div>
        {data.snippets ? (<>
          <p className="mb-2 text-xs text-[var(--muted)]">{x(`You rank 2-10 and someone else holds the snippet. You already hold ${data.snippets.owned} snippet(s) across ${data.snippets.checked} checked searches.`, `ترتيبك بين 2 و10 وغيرك يملك المقتطف. تملك حاليًا ${data.snippets.owned} مقتطف(ات) من ${data.snippets.checked} عملية بحث مفحوصة.`)}</p>
          {data.snippets.opportunities.length ? <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Keyword", "الكلمة")}</th><th className="p-2 text-start">{x("Topic", "الموضوع")}</th><th className="p-2 text-start">{x("Your position", "ترتيبك")}<MT k="your_position" l={locale} /></th><th className="p-2 text-start">{x("Snippet held by", "صاحب المقتطف")}<MT k="snippet_owner" l={locale} /></th><th className="p-2 text-start">{x("Checked", "فُحص")}<MT k="checked_at" l={locale} /></th></tr></thead>
            <tbody>{data.snippets.opportunities.map((s) => <tr key={s.keyword} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{s.keyword}</td><td className="p-2 text-xs">{s.topic}</td><td className="p-2">#{s.ownRank}</td><td className="p-2 text-xs" dir="ltr">{s.snippetUrl ? <a className="underline" href={s.snippetUrl} rel="noopener noreferrer" target="_blank">{s.snippetDomain}</a> : s.snippetDomain}</td><td className="p-2 text-xs">{day(s.observedAt)}</td></tr>)}</tbody></table>
            : <Empty>{x("No snippet chances in the checked searches right now.", "لا توجد فرص مقتطف في عمليات البحث المفحوصة حاليًا.")}</Empty>}
        </>) : <Empty>{x("Run a ranking check first.", "شغّل فحص الترتيب أولًا.")}</Empty>}
      </div>

      <div className="card overflow-x-auto" data-testid="aio-presence">
        <h2 className="mb-2 font-medium">{x("Google AI Overviews", "نظرة الذكاء الاصطناعي في جوجل")} <Chip kind="observed" x={x} /></h2>
        {data.aio ? (<>
          <p className="mb-2 text-xs text-[var(--muted)]">{x(`An AI Overview showed on ${data.aio.shown} of ${data.aio.checked} checked searches and cited your site on ${data.aio.citesYou}.`, `ظهرت نظرة الذكاء الاصطناعي في ${data.aio.shown} من ${data.aio.checked} عملية بحث مفحوصة وذكرت موقعك في ${data.aio.citesYou}.`)}</p>
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Keyword", "الكلمة")}</th><th className="p-2 text-start">{x("Topic", "الموضوع")}</th><th className="p-2 text-start">{x("AI Overview shown", "ظهرت النظرة")}<MT k="ai_overview_shown" l={locale} /></th><th className="p-2 text-start">{x("Cites your site", "تذكر موقعك")}<MT k="cites_your_site" l={locale} /></th></tr></thead>
            <tbody>{data.aio.rows.map((r) => <tr key={`${r.topic}|${r.keyword}`} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{r.keyword}</td><td className="p-2 text-xs">{r.topic}</td><td className="p-2">{r.shown ? x("Yes", "نعم") : x("No", "لا")}</td><td className="p-2">{r.shown ? (r.ownCited ? x("Yes", "نعم") : x("No", "لا")) : dash}</td></tr>)}</tbody></table>
        </>) : <Empty>{x("Run a ranking check first.", "شغّل فحص الترتيب أولًا.")}</Empty>}
      </div>

      <div className="card" data-testid="answer-ready">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x("Is each page ready to be quoted as an answer?", "هل كل صفحة جاهزة لتُقتبس كإجابة؟")} <Chip kind="observed" x={x} /></h2>{data.pages && <Csv project={project} org={org} path="aeo?format=csv&table=pages" name="answer-ready-pages.csv" x={x} />}</div>
        <p className="mb-2 text-xs text-[var(--muted)]">{x("A checklist, not a score. Pages you mapped to a keyword come first. These checks read your last crawl; they do not promise that an answer engine will use the page.", "قائمة فحص وليست درجة. الصفحات المربوطة بكلمة تأتي أولًا. تقرأ هذه الفحوص آخر زحف؛ ولا تضمن أن محرك الإجابات سيستخدم الصفحة.")}</p>
        {data.pages ? (
          <ul className="grid gap-2 text-sm">{data.pages.map((p) => (
            <li key={p.url}><details><summary className="cursor-pointer"><span dir="ltr">{p.url}</span> {p.target ? <span className="rounded border border-[var(--border)] px-1 text-xs">{x("mapped page", "صفحة مربوطة")}</span> : null} <span className="text-xs text-[var(--muted)]">{x(`${p.counts.passed} passed · ${p.counts.failed} to fix · ${p.counts.unknown} not measured`, `${p.counts.passed} ناجح · ${p.counts.failed} للإصلاح · ${p.counts.unknown} غير مقاس`)}</span></summary>
              <ul className="ms-5 mt-1 grid gap-1">{p.checks.map((c) => <li key={c.id}><span className={c.state === "pass" ? "text-[var(--accent)]" : c.state === "fail" ? "text-[var(--danger)]" : "text-[var(--muted)]"}>{c.state === "pass" ? x("Pass", "ناجح") : c.state === "fail" ? x("Fix", "إصلاح") : x("Not measured", "غير مقاس")}</span> · {c.label[ar ? "ar" : "en"]}{c.state === "fail" ? <span className="text-xs text-[var(--muted)]"> — {c.fix[ar ? "ar" : "en"]}</span> : null}</li>)}</ul></details></li>))}</ul>
        ) : <Empty>{x("Run a site check first, then the pages appear here.", "شغّل فحص الموقع أولًا لتظهر الصفحات هنا.")}</Empty>}
      </div>
    </div>
  );
}

/* ---------------- S1: search visibility ---------------- */
export type Vis = {
  sentiment: { method: string };
  topics: { topic: string; google: { keywords: number; checked: number; top3: number; top10: number; best: number | null } | null; aio: { checked: number; shown: number; citesYou: number } | null; ai: { surface: string; method: string; answers: number; mentions: number; citations: number; positive: number; neutral: number; negative: number }[] }[] | null;
};
const SURF: Record<string, { en: string; ar: string }> = { chatgpt: { en: "ChatGPT", ar: "شات جي بي تي" }, gemini: { en: "Gemini", ar: "جيميني" }, claude: { en: "Claude", ar: "كلود" }, perplexity: { en: "Perplexity", ar: "بيربليكسيتي" }, google_ai_mode: { en: "Google AI Mode", ar: "وضع الذكاء الاصطناعي في جوجل" } };
const METH: Record<string, { en: string; ar: string }> = { ai_interface: { en: "what people see", ar: "ما يراه الناس" }, ai_model_api: { en: "model API", ar: "واجهة النموذج" } };

export function VisibilityView({ org, project, locale, data }: { org: string; project: string; locale: string; data: Vis }) {
  const x = bi(locale), ar = locale === "ar";
  const th = "p-2 text-start";
  return (
    <div className="grid gap-4" data-testid="search-visibility">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><Chip kind="observed" x={x} /><span>{x("Three separate sources, side by side per topic. There is no combined score: Google rankings, AI Overviews and AI answers are measured differently. A dash means not checked yet, never zero.", "ثلاثة مصادر منفصلة جنبًا إلى جنب لكل موضوع. لا توجد درجة مجمّعة: ترتيب جوجل ونظرة الذكاء الاصطناعي وإجابات الذكاء تُقاس بطرق مختلفة. الشرطة تعني لم يُفحص بعد وليس صفرًا.")}</span></p>
      {data.topics ? (<>
        <div className="flex justify-end"><Csv project={project} org={org} path="search-visibility?format=csv" name="search-visibility.csv" x={x} /></div>
        <div className="card overflow-x-auto" data-testid="vis-google">
          <h2 className="mb-2 font-medium">{x("Google rankings", "ترتيب جوجل")} <Chip kind="observed" x={x} /> <span className="text-xs font-normal text-[var(--muted)]">{x("Source: DataForSEO search checks", "المصدر: فحوص بحث DataForSEO")}</span></h2>
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className={th}>{x("Topic", "الموضوع")}</th><th className={th}>{x("Searches checked", "عمليات بحث مفحوصة")}<MT k="searches_checked" l={locale} /></th><th className={th}>{x("In top 3", "ضمن أول 3")}<MT k="in_top_3" l={locale} /></th><th className={th}>{x("In top 10", "ضمن أول 10")}<MT k="in_top_10" l={locale} /></th><th className={th}>{x("Best position", "أفضل ترتيب")}<MT k="best_position" l={locale} /></th></tr></thead>
            <tbody>{data.topics.map((t) => <tr key={t.topic} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{t.topic}</td><td className="p-2">{t.google ? frac(t.google.checked, t.google.keywords) : dash}</td><td className="p-2">{t.google && t.google.checked ? t.google.top3 : dash}</td><td className="p-2">{t.google && t.google.checked ? t.google.top10 : dash}</td><td className="p-2">{t.google?.best ? `#${t.google.best}` : dash}</td></tr>)}</tbody></table>
        </div>
        <div className="card overflow-x-auto" data-testid="vis-aio">
          <h2 className="mb-2 font-medium">{x("Google AI Overviews", "نظرة الذكاء الاصطناعي في جوجل")} <Chip kind="observed" x={x} /> <span className="text-xs font-normal text-[var(--muted)]">{x("Source: the same search checks", "المصدر: نفس فحوص البحث")}</span></h2>
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className={th}>{x("Topic", "الموضوع")}</th><th className={th}>{x("Overview shown", "ظهرت النظرة")}<MT k="ai_overview_shown" l={locale} /></th><th className={th}>{x("Cites your site", "تذكر موقعك")}<MT k="cites_your_site" l={locale} /></th></tr></thead>
            <tbody>{data.topics.map((t) => <tr key={t.topic} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{t.topic}</td><td className="p-2">{t.aio ? frac(t.aio.shown, t.aio.checked) : dash}</td><td className="p-2">{t.aio && t.aio.shown ? frac(t.aio.citesYou, t.aio.shown) : dash}</td></tr>)}</tbody></table>
        </div>
        <div className="card overflow-x-auto" data-testid="vis-ai">
          <h2 className="mb-2 font-medium">{x("AI answers", "إجابات الذكاء الاصطناعي")} <Chip kind="observed" x={x} /> <span className="text-xs font-normal text-[var(--muted)]">{x("Source: your prompt lists. Tone is generated.", "المصدر: قوائم أسئلتك. النبرة مولّدة.")}</span></h2>
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className={th}>{x("Topic", "الموضوع")}</th><th className={th}>{x("AI assistant", "المساعد")}</th><th className={th}>{x("Answers", "الإجابات")}<MT k="answers_checked" l={locale} /></th><th className={th}>{x("Mention you", "تذكرك")}<MT k="mention_you" l={locale} /></th><th className={th}>{x("Link to you", "تربط بك")}<MT k="link_to_you" l={locale} /></th><th className={th}>{x("Tone (generated)", "النبرة (مولّدة)")}<MT k="tone" l={locale} /></th></tr></thead>
            <tbody>{data.topics.flatMap((t) => t.ai.length ? t.ai.map((s) => <tr key={`${t.topic}|${s.method}|${s.surface}`} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{t.topic}</td><td className="p-2">{SURF[s.surface]?.[ar ? "ar" : "en"] ?? s.surface} <span className="text-xs text-[var(--muted)]">({METH[s.method]?.[ar ? "ar" : "en"] ?? s.method})</span></td><td className="p-2">{s.answers}</td><td className="p-2">{frac(s.mentions, s.answers)}</td><td className="p-2">{frac(s.citations, s.answers)}</td><td className="p-2 text-xs">{s.mentions ? x(`${s.positive} positive · ${s.neutral} neutral · ${s.negative} negative`, `${s.positive} إيجابي · ${s.neutral} محايد · ${s.negative} سلبي`) : dash}</td></tr>) : [<tr key={t.topic} className="border-b border-[var(--border)] last:border-0"><td className="p-2">{t.topic}</td><td className="p-2 text-[var(--muted)]" colSpan={5}>{x("No AI answers collected for this topic yet.", "لم تُجمع إجابات ذكاء اصطناعي لهذا الموضوع بعد.")}</td></tr>])}</tbody></table>
          <p className="mt-2 text-xs text-[var(--muted)]">{data.sentiment.method}</p>
        </div>
      </>) : <Empty>{x("Nothing to show yet. Add a keyword list in the rank tracker and a question list in AI visibility; then each topic appears here.", "لا شيء للعرض بعد. أضف قائمة كلمات في متتبع الترتيب وقائمة أسئلة في ظهور الذكاء الاصطناعي لتظهر المواضيع هنا.")}</Empty>}
    </div>
  );
}

/* ---------------- S5: where you can appear ---------------- */
export type Where = { engines: { bing: boolean; youtube: boolean }; surfaces: string[]; topics: { topic: string; cells: Record<string, { state: "present" | "missing" | "eligible" | "unknown"; evidence: string }> }[] | null };
const WS: Record<string, { en: string; ar: string }> = { google: { en: "Google", ar: "جوجل" }, bing: { en: "Bing", ar: "بينج" }, aio: { en: "Google AI Overviews", ar: "نظرة الذكاء في جوجل" }, chatgpt: { en: "ChatGPT", ar: "شات جي بي تي" }, gemini: { en: "Gemini", ar: "جيميني" }, claude: { en: "Claude", ar: "كلود" }, perplexity: { en: "Perplexity", ar: "بيربليكسيتي" }, youtube: { en: "YouTube", ar: "يوتيوب" } };
const STATE: Record<string, { en: string; ar: string; cls: string }> = { present: { en: "Present", ar: "موجود", cls: "text-[var(--accent)]" }, missing: { en: "Missing", ar: "غائب", cls: "text-[var(--danger)]" }, eligible: { en: "Can appear", ar: "يمكن الظهور", cls: "text-[var(--warn)]" }, unknown: { en: "Unknown", ar: "غير معروف", cls: "text-[var(--muted)]" } };

export function WhereView({ org, project, locale, data }: { org: string; project: string; locale: string; data: Where }) {
  const x = bi(locale), ar = locale === "ar";
  return (
    <div className="grid gap-4" data-testid="where-you-appear">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><Chip kind="observed" x={x} /><span>{x("Present = your site shows up. Missing = we checked and you are absent. Can appear = the place exists for this topic but has not shown you yet. Unknown = not tracked or no data (never counted as missing).", "موجود = يظهر موقعك. غائب = فحصنا ولم تظهر. يمكن الظهور = المكان موجود لهذا الموضوع لكنه لم يعرض موقعك بعد. غير معروف = غير مُتتبَّع أو لا توجد بيانات (لا يُحسب غيابًا).")}</span></p>
      {!data.engines.bing || !data.engines.youtube ? <p className="text-xs text-[var(--muted)]" data-testid="engines-off">{x("Bing and YouTube are switched off for now, so those columns stay unknown until they are turned on and a keyword list uses them.", "بينج ويوتيوب متوقفان حاليًا، لذا تبقى أعمدتهما غير معروفة حتى تُفعَّل وتستخدمها قائمة كلمات.")}</p> : null}
      {data.topics ? (
        <div className="card overflow-x-auto"><div className="mb-2 flex justify-end"><Csv project={project} org={org} path="where-you-appear?format=csv" name="where-you-appear.csv" x={x} /></div>
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Topic", "الموضوع")}</th>{data.surfaces.map((s) => <th key={s} className="p-2 text-start">{WS[s]?.[ar ? "ar" : "en"] ?? s}</th>)}</tr></thead>
            <tbody>{data.topics.map((t) => <tr key={t.topic} className="border-b border-[var(--border)] align-top last:border-0"><td className="p-2 font-medium">{t.topic}</td>{data.surfaces.map((s) => { const c = t.cells[s]!; return <td key={s} className="p-2" title={c.evidence}><span className={STATE[c.state]!.cls}>{STATE[c.state]![ar ? "ar" : "en"]}</span><div className="max-w-[12rem] text-xs text-[var(--muted)]">{c.evidence}</div></td>; })}</tr>)}</tbody></table>
        </div>
      ) : <Empty>{x("Add a keyword list or a question list and each topic gets a row here.", "أضف قائمة كلمات أو أسئلة ليحصل كل موضوع على صف هنا.")}</Empty>}
    </div>
  );
}

/* ---------------- G2: AI citation opportunities ---------------- */
export type Citations = { evidence: { answers: number }; opportunities: { domain: string; type: string | null; answers: number; prompts: string[]; topics: string[]; surfaces: string[]; sampleUrl: string; competitorsCitedWith: string[]; outreach: string; note: string | null }[] | null };
const OUT: Record<string, { en: string; ar: string }> = { new: { en: "New", ar: "جديد" }, contacted: { en: "Contacted", ar: "تم التواصل" }, won: { en: "Won a mention", ar: "حصلنا على ذكر" }, skipped: { en: "Skipped", ar: "تخطّينا" } };

export function CitationsView({ org, project, locale, data, canWrite }: { org: string; project: string; locale: string; data: Citations; canWrite: boolean }) {
  const x = bi(locale), ar = locale === "ar", router = useRouter();
  async function set(domain: string, status: string) {
    const r = await put(`/api/projects/${project}/citation-outreach`, org, { domain, status });
    if (r.ok) { toast(x("Saved.", "تم الحفظ."), "ok"); router.refresh(); } else toast(r.error ?? x("Could not save.", "تعذر الحفظ."), "error");
  }
  return (
    <div className="grid gap-4" data-testid="citation-opps">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><Chip kind="observed" x={x} /><span>{x(`Sites that AI assistants linked to in ${data.evidence.answers} collected answers where your site was not linked. This is evidence of where answers come from, not proof that a mention there would change an answer.`, `مواقع ربطت بها المساعدات في ${data.evidence.answers} إجابة مجمّعة لم يُربط فيها موقعك. هذا دليل على مصدر الإجابات وليس إثباتًا بأن الذكر هناك سيغيّر إجابة.`)}</span></p>
      <div className="card overflow-x-auto">
        <div className="mb-2 flex justify-end">{data.opportunities && <button type="button" className="btn btn-ghost text-xs" onClick={async () => { if (!(await downloadFile(`/api/projects/${project}/citation-opportunities?format=csv`, org, "citation-outreach-list.csv"))) toast(x("Could not build the file.", "تعذّر إنشاء الملف."), "error"); }}>{x("Download outreach list (CSV)", "تنزيل قائمة التواصل (CSV)")}</button>}</div>
        {data.opportunities ? (
          <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Site", "الموقع")}</th><th className="p-2 text-start">{x("Times linked", "مرات الربط")}<MT k="times_linked" l={locale} /></th><th className="p-2 text-start">{x("Topics", "المواضيع")}</th><th className="p-2 text-start">{x("AI assistants", "المساعدات")}</th><th className="p-2 text-start">{x("Rivals linked in the same answers", "منافسون رُبط بهم في نفس الإجابات")}</th><th className="p-2 text-start">{x("Example page", "صفحة مثال")}</th><th className="p-2 text-start">{x("Outreach", "التواصل")}</th></tr></thead>
            <tbody>{data.opportunities.map((o) => <tr key={o.domain} className="border-b border-[var(--border)] align-top last:border-0"><td className="p-2" dir="ltr">{o.domain}</td><td className="p-2">{o.answers}</td><td className="p-2 text-xs">{o.topics.join(", ") || dash}</td><td className="p-2 text-xs">{o.surfaces.map((s) => SURF[s]?.[ar ? "ar" : "en"] ?? s).join(", ")}</td><td className="p-2 text-xs" dir="ltr">{o.competitorsCitedWith.join(", ") || dash}</td><td className="p-2 text-xs" dir="ltr"><a className="underline" href={o.sampleUrl} rel="noopener noreferrer" target="_blank">{x("open", "افتح")}</a></td>
              <td className="p-2">{canWrite ? <select className="input" aria-label={x("Outreach status", "حالة التواصل")} value={o.outreach} onChange={(e) => set(o.domain, e.target.value)}>{Object.keys(OUT).map((k) => <option key={k} value={k}>{OUT[k]![ar ? "ar" : "en"]}</option>)}</select> : OUT[o.outreach]?.[ar ? "ar" : "en"]}</td></tr>)}</tbody></table>
        ) : <Empty>{x("No AI answers collected yet. Add a question list in AI visibility and run it; the sites the answers link to will appear here.", "لم تُجمع إجابات بعد. أضف قائمة أسئلة في ظهور الذكاء الاصطناعي وشغّلها لتظهر المواقع المرتبط بها هنا.")}</Empty>}
      </div>
    </div>
  );
}

/* ---------------- S4: platform presence ---------------- */
export type Presence = { sameAsKnown: boolean; note: string; platforms: { id: string; en: string; ar: string; found: boolean | null; profileUrl: string | null; foundBy: string | null; linkedFromSite: boolean | null; nameOk: boolean | null; descriptionOk: boolean | null; lastActivity: string | null; activityPublic: boolean; checkedAt: string | null }[] };
const tri = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");
const unTri = (s: FormDataEntryValue | null) => (s === "yes" ? true : s === "no" ? false : null);

function PresenceRow({ p, org, project, locale, canWrite }: { p: Presence["platforms"][number]; org: string; project: string; locale: string; canWrite: boolean }) {
  const x = bi(locale), ar = locale === "ar", router = useRouter(), [open, setOpen] = useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), url = String(f.get("url") ?? "").trim(), last = String(f.get("last") ?? "").trim();
    const r = await put(`/api/projects/${project}/platform-presence/${p.id}`, org, { found: unTri(f.get("found")), nameOk: unTri(f.get("name")), descriptionOk: unTri(f.get("desc")), profileUrl: url || null, lastActivity: last || null });
    if (r.ok) { toast(x("Saved.", "تم الحفظ."), "ok"); setOpen(false); router.refresh(); } else toast(r.error ?? x("Could not save.", "تعذر الحفظ."), "error");
  }
  const t = (v: boolean | null) => (v === null ? dash : v ? x("Yes", "نعم") : x("No", "لا"));
  return (
    <tr className="border-b border-[var(--border)] align-top last:border-0">
      <td className="p-2 font-medium">{ar ? p.ar : p.en}</td>
      <td className="p-2">{p.found === null ? x("Unknown", "غير معروف") : p.found ? x("Found", "موجود") : x("No profile", "لا يوجد ملف")}<div className="text-xs text-[var(--muted)]">{p.foundBy === "sameAs" ? x("from your site links", "من روابط موقعك") : p.foundBy === "you" ? x("confirmed by you", "أكّدته أنت") : ""}</div></td>
      <td className="p-2">{p.id === "website" ? dash : t(p.linkedFromSite)}</td>
      <td className="p-2">{t(p.nameOk)}</td><td className="p-2">{t(p.descriptionOk)}</td>
      <td className="p-2">{p.activityPublic ? day(p.lastActivity) : <span className="text-xs text-[var(--muted)]">{x("not public", "غير علني")}</span>}</td>
      <td className="break-all p-2 text-xs" dir="ltr">{p.profileUrl ?? dash}</td>
      <td className="p-2">{canWrite && p.id !== "website" ? (open ? (
        <form onSubmit={save} className="grid gap-1 text-xs" data-testid={`presence-form-${p.id}`}>
          <label className="grid gap-0.5">{x("Profile found?", "هل الملف موجود؟")}<select name="found" defaultValue={tri(p.found)} className="input"><option value="">{x("Not sure", "غير متأكد")}</option><option value="yes">{x("Yes", "نعم")}</option><option value="no">{x("No profile", "لا يوجد")}</option></select></label>
          <label className="grid gap-0.5">{x("Profile address", "عنوان الملف")}<input name="url" defaultValue={p.profileUrl ?? ""} className="input" dir="ltr" maxLength={500} /></label>
          <label className="grid gap-0.5">{x("Name matches your site?", "الاسم يطابق موقعك؟")}<select name="name" defaultValue={tri(p.nameOk)} className="input"><option value="">{x("Not checked", "لم يُفحص")}</option><option value="yes">{x("Yes", "نعم")}</option><option value="no">{x("No", "لا")}</option></select></label>
          <label className="grid gap-0.5">{x("Description matches?", "الوصف يطابق؟")}<select name="desc" defaultValue={tri(p.descriptionOk)} className="input"><option value="">{x("Not checked", "لم يُفحص")}</option><option value="yes">{x("Yes", "نعم")}</option><option value="no">{x("No", "لا")}</option></select></label>
          {p.activityPublic && <label className="grid gap-0.5">{x("Last public post", "آخر منشور علني")}<input name="last" type="date" defaultValue={p.lastActivity ?? ""} className="input" /></label>}
          <span className="flex gap-2"><button className="btn">{x("Save", "حفظ")}</button><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{x("Cancel", "إلغاء")}</button></span>
        </form>) : <button type="button" className="btn btn-ghost text-xs" onClick={() => setOpen(true)}>{x("Edit", "تعديل")}</button>) : null}</td>
    </tr>
  );
}

export function PresenceView({ org, project, locale, data, canWrite }: { org: string; project: string; locale: string; data: Presence; canWrite: boolean }) {
  const x = bi(locale);
  return (
    <div className="grid gap-4" data-testid="platform-presence">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><Chip kind="observed" x={x} /><span>{x("Information only. DDSEO never posts to or manages your accounts and shows no social rankings. \"Found\" comes from the links on your site (sameAs) or what you confirm; anything else stays unknown. Name, description and last-post date are what you enter.", "معلومات فقط. لا ينشر DDSEO على حساباتك ولا يديرها ولا يعرض ترتيبات اجتماعية. «موجود» يأتي من روابط موقعك (sameAs) أو من تأكيدك؛ وغير ذلك يبقى غير معروف. الاسم والوصف وتاريخ آخر منشور تدخلها أنت.")}</span></p>
      {!data.sameAsKnown && <p className="text-xs text-[var(--muted)]" data-testid="no-facts">{x("Save your brand facts (GEO › Brand facts) so your site's profile links can be read.", "احفظ حقائق علامتك (الذكاء الاصطناعي › حقائق العلامة) ليُقرأ روابط ملفاتك.")}</p>}
      <div className="card overflow-x-auto">
        <div className="mb-2 flex justify-end"><Csv project={project} org={org} path="platform-presence?format=csv" name="platform-presence.csv" x={x} /></div>
        <table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Platform", "المنصة")}</th><th className="p-2 text-start">{x("Profile", "الملف")}</th><th className="p-2 text-start">{x("Linked from your site", "مرتبط من موقعك")}<MT k="linked_from_site" l={locale} /></th><th className="p-2 text-start">{x("Name matches", "الاسم يطابق")}<MT k="name_matches" l={locale} /></th><th className="p-2 text-start">{x("Description matches", "الوصف يطابق")}<MT k="description_matches" l={locale} /></th><th className="p-2 text-start">{x("Last public post", "آخر منشور علني")}</th><th className="p-2 text-start">{x("Address", "العنوان")}</th><th className="p-2" /></tr></thead>
          <tbody>{data.platforms.map((p) => <PresenceRow key={p.id} p={p} org={org} project={project} locale={locale} canWrite={canWrite} />)}</tbody></table>
      </div>
    </div>
  );
}

/* ---------------- G1: prompt tracker tools (settings, suggestions, tone, answer changes) ---------------- */
type Diff = { from: string; to: string; brand: "gained" | "lost" | "same"; citedAdded: string[]; citedRemoved: string[]; mentionsAdded: string[]; mentionsRemoved: string[]; sentiment: { from: string | null; to: string | null } | null; wordsChanged: number | null };
const TONE: Record<string, { en: string; ar: string }> = { positive: { en: "positive", ar: "إيجابية" }, neutral: { en: "neutral", ar: "محايدة" }, negative: { en: "negative", ar: "سلبية" } };

export function PromptTools({ org, cohort, topic, schedule, canWrite, locale }: { org: string; cohort: string; topic: string | null; schedule: string; canWrite: boolean; locale: string }) {
  const x = bi(locale), ar = locale === "ar", router = useRouter();
  const [sugg, setSugg] = useState<{ text: string; origin: string }[] | null | undefined>(undefined);
  const [hist, setHist] = useState<{ prompt: string; surface: string; method: string; diffs: Diff[] }[] | null | undefined>(undefined);
  const [tone, setTone] = useState<{ surface: string; method: string; sentiment: { positive: number; neutral: number; negative: number; unclear: number } }[] | undefined>(undefined);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  async function saveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await patch(`/api/cohorts/${cohort}`, org, { topic: String(f.get("topic") ?? "").trim() || null, schedule: f.get("schedule") });
    if (r.ok) { toast(x("Saved.", "تم الحفظ."), "ok"); router.refresh(); } else toast(r.error ?? x("Could not save.", "تعذر الحفظ."), "error");
  }
  async function addPicked() {
    const r = await post(`/api/cohorts/${cohort}/prompts`, org, { prompts: [...picked] });
    if (r.ok) { toast(x("Added as a new version of the list.", "أُضيفت كنسخة جديدة من القائمة."), "ok"); setPicked(new Set()); setSugg(undefined); router.refresh(); } else toast(r.error ?? x("Could not add.", "تعذرت الإضافة."), "error");
  }
  const when = (d: string) => d.slice(0, 10);
  return (
    <div className="grid gap-3 border-t border-[var(--border)] pt-3 text-sm" data-testid="prompt-tools">
      {canWrite && (
        <form onSubmit={saveSettings} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs">{x("Topic", "الموضوع")}<input name="topic" defaultValue={topic ?? ""} maxLength={120} className="input" placeholder={x("same name as a keyword list", "نفس اسم قائمة كلمات")} /></label>
          <label className="grid gap-1 text-xs">{x("Run these questions", "تشغيل هذه الأسئلة")}<select name="schedule" defaultValue={schedule} className="input"><option value="daily">{x("Every day", "كل يوم")}</option><option value="weekly">{x("Every week (Monday)", "كل أسبوع (الاثنين)")}</option><option value="off">{x("Only when I click", "فقط عند الضغط")}</option></select></label>
          <button className="btn btn-ghost">{x("Save", "حفظ")}</button>
          <span className="text-xs text-[var(--muted)]">{x("Scheduled runs need a DataForSEO key and run at night.", "التشغيل المجدول يحتاج مفتاح DataForSEO ويعمل ليلًا.")}</span>
        </form>)}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost text-xs" onClick={async () => { const r = await get(`/api/cohorts/${cohort}/suggestions`, org); setSugg(r?.suggestions ?? null); }}>{x("Suggest questions", "اقترح أسئلة")}</button>
        <button type="button" className="btn btn-ghost text-xs" onClick={async () => { const r = await get(`/api/cohorts/${cohort}/history`, org); setHist(r?.series ?? null); }}>{x("What changed between answers", "ما الذي تغيّر بين الإجابات")}</button>
        <button type="button" className="btn btn-ghost text-xs" onClick={async () => { const r = await get(`/api/cohorts/${cohort}/metrics`, org); setTone(r?.series ?? []); }}>{x("Tone of answers", "نبرة الإجابات")}</button>
      </div>
      {sugg !== undefined && (sugg ? (
        <div data-testid="prompt-suggestions"><p className="mb-1 text-xs text-[var(--muted)]">{x("Generated from your keywords and the questions seen in searches. Tick the ones you want to track.", "مولّدة من كلماتك والأسئلة المرصودة في البحث. اختر ما تريد تتبعه.")}</p>
          <ul className="grid gap-1">{sugg.map((s) => <li key={s.text}><label className="flex items-start gap-2"><input type="checkbox" checked={picked.has(s.text)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(s.text); else n.delete(s.text); return n; })} /><span>{s.text} <span className="text-xs text-[var(--muted)]">({s.origin === "question" ? x("from a question", "من سؤال") : x("from a keyword", "من كلمة")})</span></span></label></li>)}</ul>
          {canWrite && <button type="button" className="btn mt-2" disabled={!picked.size} onClick={addPicked}>{x("Add selected", "أضف المحدد")}</button>}</div>
      ) : <p className="text-sm text-[var(--muted)]">{x("No new suggestions yet. Track keywords and run a ranking check first.", "لا اقتراحات جديدة بعد. تتبّع كلمات وشغّل فحص الترتيب أولًا.")}</p>)}
      {hist !== undefined && (hist ? (
        <ul className="grid gap-2" data-testid="answer-history">{hist.map((h) => <li key={`${h.prompt}|${h.method}|${h.surface}`}><div className="font-medium">{h.prompt} <span className="text-xs text-[var(--muted)]">{SURF[h.surface]?.[ar ? "ar" : "en"] ?? h.surface} · {METH[h.method]?.[ar ? "ar" : "en"] ?? h.method}</span></div>
          <ul className="ms-4 list-disc text-xs">{h.diffs.slice(0, 4).map((d) => <li key={d.to}>{when(d.from)} → {when(d.to)}: {d.brand === "gained" ? x("you are now mentioned", "أصبحت مذكورًا") : d.brand === "lost" ? x("you are no longer mentioned", "لم تعد مذكورًا") : x("mention unchanged", "الذكر لم يتغير")}{d.citedAdded.length ? `; ${x("new links", "روابط جديدة")}: ${d.citedAdded.join(", ")}` : ""}{d.citedRemoved.length ? `; ${x("dropped links", "روابط أُسقطت")}: ${d.citedRemoved.join(", ")}` : ""}{d.sentiment ? `; ${x("tone", "النبرة")}: ${d.sentiment.from ? TONE[d.sentiment.from]![ar ? "ar" : "en"] : dash} → ${d.sentiment.to ? TONE[d.sentiment.to]![ar ? "ar" : "en"] : dash} (${x("generated", "مولّد")})` : ""}{d.wordsChanged !== null ? `; ${x("wording changed", "تغيّر النص")} ${d.wordsChanged}%` : ""}</li>)}</ul></li>)}</ul>
      ) : <p className="text-sm text-[var(--muted)]">{x("Not enough collected answers yet. A change needs at least two answers to the same question.", "لا توجد إجابات كافية بعد. يحتاج رصد التغيّر إجابتين على الأقل لنفس السؤال.")}</p>)}
      {tone !== undefined && (tone.length ? (
        <table className="text-start text-xs" data-testid="tone-table"><thead><tr className="text-[var(--muted)]"><th className="pe-3 text-start">{x("AI assistant", "المساعد")}</th><th className="pe-3 text-start">{x("Positive", "إيجابية")}</th><th className="pe-3 text-start">{x("Neutral", "محايدة")}</th><th className="pe-3 text-start">{x("Negative", "سلبية")}</th><th className="text-start">{x("Unclear", "غير واضحة")}</th></tr></thead>
          <tbody>{tone.map((s) => <tr key={`${s.method}|${s.surface}`}><td className="pe-3">{SURF[s.surface]?.[ar ? "ar" : "en"] ?? s.surface} ({METH[s.method]?.[ar ? "ar" : "en"] ?? s.method})</td><td className="pe-3">{s.sentiment.positive}</td><td className="pe-3">{s.sentiment.neutral}</td><td className="pe-3">{s.sentiment.negative}</td><td>{s.sentiment.unclear}</td></tr>)}</tbody></table>
      ) : <p className="text-sm text-[var(--muted)]">{x("No answers collected yet.", "لم تُجمع إجابات بعد.")}</p>)}
      {tone !== undefined && tone.length > 0 && <p className="text-xs text-[var(--muted)]">{x("Tone is generated by word-list rules from the sentences that mention your brand, so treat it as a hint and correct answers that look wrong.", "النبرة مولّدة بقواعد كلمات من الجمل التي تذكر علامتك، فاعتبرها إشارة وصحّح الإجابات التي تبدو خاطئة.")}</p>}
    </div>
  );
}
