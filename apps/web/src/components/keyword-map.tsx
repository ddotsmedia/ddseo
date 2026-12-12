"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { post } from "@/lib/client";
import { toast } from "./toast";

export type KMap = {
  keywordsChecked: number; method: string;
  clusters: { id: number; keywords: string[]; sharedUrls: string[]; size: number }[];
  mapping: { keyword: string; rank: number | null; targetUrl: string | null; source: "manual" | "gsc" | "serp" | null }[];
  cannibalisation: { serp: { keyword: string; pages: string[] }[]; searchConsole: { query: string; pages: { page: string; impressions: number; clicks: number }[] }[] };
};
type Brief = { id: string; model: string | null; evidence: { titles?: string[]; paa?: string[]; sharedTerms?: string[]; cluster?: string[] }; result: { title: string; audience: string; outline: { heading: string; points: string[] }[]; questions: string[]; mustCover: string[] } };
const dash = "—";
const SRC = { manual: { en: "You set it", ar: "حددتها أنت" }, gsc: { en: "Search Console", ar: "Search Console" }, serp: { en: "Search result check", ar: "فحص نتائج البحث" } };

function BriefView({ b, locale }: { b: Brief; locale: string }) {
  const x = bi(locale);
  return (
    <div className="card grid gap-2 text-sm" data-testid="brief-result">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><span className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-2 py-0.5 text-[var(--warn)]">{x("AI generated", "مولّد بالذكاء الاصطناعي")}</span>{b.model && <span>{b.model}</span>}</p>
      <h3 className="text-base font-medium">{b.result.title}</h3>
      <p>{b.result.audience}</p>
      <ol className="ms-5 list-decimal">{b.result.outline.map((o, i) => <li key={i}><b>{o.heading}</b><ul className="ms-4 list-disc">{o.points.map((p, j) => <li key={j}>{p}</li>)}</ul></li>)}</ol>
      {b.result.questions.length > 0 && <p><b>{x("Questions to answer", "أسئلة للإجابة عنها")}:</b> {b.result.questions.join(" · ")}</p>}
      {b.result.mustCover.length > 0 && <p><b>{x("Cover these terms", "غطِّ هذه المصطلحات")}:</b> {b.result.mustCover.join(", ")}</p>}
      <details className="text-xs text-[var(--muted)]"><summary>{x("What this is based on", "على ماذا يعتمد")}</summary>
        <p>{x(`${b.evidence.titles?.length ?? 0} top-result titles, ${b.evidence.paa?.length ?? 0} People Also Ask questions${b.evidence.cluster ? `, ${b.evidence.cluster.length} keywords of the cluster` : ""}.`, `${b.evidence.titles?.length ?? 0} عناوين من أعلى النتائج و${b.evidence.paa?.length ?? 0} أسئلة${b.evidence.cluster ? ` و${b.evidence.cluster.length} كلمات من المجموعة` : ""}.`)}</p>
        {b.evidence.sharedTerms?.length ? <p>{x("Shared terms", "مصطلحات مشتركة")}: {b.evidence.sharedTerms.join(", ")}</p> : null}
      </details>
    </div>
  );
}

export function KeywordMap({ org, project, locale, data, canWrite }: { org: string; project: string; locale: string; data: KMap; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function makeBrief(key: string, keyword: string, cluster?: string[]) {
    setBusy(key);
    const r = await post(`/api/projects/${project}/ai/brief`, org, cluster && cluster.length > 1 ? { keyword, cluster } : { keyword });
    setBusy(null);
    if (r.ok) setBrief(r.data as Brief); else toast(r.data?.message ?? x("Could not write the brief. Please try again.", "تعذرت كتابة الملخص. حاول مرة أخرى."), "error");
  }
  async function pin(e: React.FormEvent<HTMLFormElement>, keyword: string) {
    e.preventDefault();
    const pageUrl = String(new FormData(e.currentTarget).get("page") ?? "").trim();
    const r = await post(`/api/projects/${project}/keyword-map`, org, { keyword, pageUrl });
    if (r.ok) { toast(x("Page saved for this keyword.", "تم حفظ الصفحة لهذه الكلمة."), "ok"); router.refresh(); } else toast(r.error ?? x("Could not save.", "تعذر الحفظ."), "error");
  }
  async function unpin(keyword: string) { const r = await post(`/api/projects/${project}/keyword-map/remove`, org, { keyword }); if (r.ok) router.refresh(); }
  const cann = data.cannibalisation;
  return (
    <div className="grid gap-4" data-testid="keyword-map">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><span className="rounded border border-[var(--border)] px-2 py-0.5">{x("Observed", "مرصود")}</span><span>{x("Built from the search results already checked. 3 or more shared pages put two keywords in the same topic.", "مبني على نتائج البحث المفحوصة. 3 صفحات مشتركة أو أكثر تضع كلمتين في الموضوع نفسه.")}</span></p>
      {data.keywordsChecked === 0 ? <p className="card text-sm text-[var(--muted)]" data-testid="map-empty">{x("No checked keywords yet. Add a list in Rank tracker and check rankings first.", "لا توجد كلمات مفحوصة بعد. أضف قائمة في متتبع الترتيب وافحص أولًا.")}</p> : null}

      <div className="card" data-testid="clusters">
        <h2 className="mb-2 font-medium">{x("Topics (keywords that share search results)", "المواضيع (كلمات تتشارك نتائج البحث)")}</h2>
        {data.clusters.length === 0 ? <p className="text-sm text-[var(--muted)]">{dash}</p> : <ul className="grid gap-3 text-sm">{data.clusters.map((c) => (
          <li key={c.id} className="border-b border-[var(--border)] pb-3 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{x(`Topic ${c.id} · ${c.size} keywords`, `الموضوع ${c.id} · ${c.size} كلمة`)}</span>
              {canWrite && <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => makeBrief(`c${c.id}`, c.keywords[0]!, c.keywords.slice(0, 12))}>{busy === `c${c.id}` ? x("Writing…", "جارٍ الكتابة…") : x("Write a brief for this topic", "اكتب ملخصًا لهذا الموضوع")}</button>}</div>
            <p>{c.keywords.join(" · ")}</p>
            {c.sharedUrls.length > 0 && <p className="break-all text-xs text-[var(--muted)]" dir="ltr">{x("Pages in common", "صفحات مشتركة")}: {c.sharedUrls.slice(0, 4).join(", ")}</p>}
          </li>))}</ul>}
      </div>
      {brief && <BriefView b={brief} locale={locale} />}

      <div className="card overflow-x-auto p-0" data-testid="page-map">
        <h2 className="p-3 font-medium">{x("Which page should rank for each keyword", "أي صفحة يجب أن تتصدر لكل كلمة")}</h2>
        {data.mapping.length === 0 ? <p className="px-3 pb-3 text-sm text-[var(--muted)]">{dash}</p> : (
          <table className="w-full text-start text-sm"><thead><tr className="border-y border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{x("Keyword", "الكلمة")}</th><th className="p-3 text-start">{x("Page", "الصفحة")}</th><th className="p-3 text-start">{x("From", "المصدر")}</th><th className="p-3" /></tr></thead>
            <tbody>{data.mapping.map((m) => (
              <tr key={m.keyword} className="border-b border-[var(--border)] align-top last:border-0">
                <td className="p-3">{m.keyword}</td><td className="break-all p-3 text-xs" dir="ltr">{m.targetUrl ?? x("No page found yet", "لا توجد صفحة بعد")}</td>
                <td className="p-3 text-xs">{m.source ? SRC[m.source][locale === "ar" ? "ar" : "en"] : dash}</td>
                <td className="p-3">{canWrite && (m.source === "manual" ? <button type="button" className="underline" onClick={() => unpin(m.keyword)}>{x("Clear", "إزالة")}</button> :
                  <form onSubmit={(e) => pin(e, m.keyword)} className="flex gap-1"><input name="page" required placeholder="https://" className="input w-40" dir="ltr" /><button className="btn btn-ghost">{x("Set", "تعيين")}</button></form>)}</td>
              </tr>))}</tbody></table>)}
      </div>

      <div className="card" data-testid="cannibalisation">
        <h2 className="mb-2 font-medium">{x("Pages competing with each other", "صفحات تتنافس فيما بينها")}</h2>
        {cann.serp.length === 0 && cann.searchConsole.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("No keyword has two of your pages in its results.", "لا توجد كلمة تظهر لها صفحتان لك في النتائج.")}</p> : (
          <ul className="grid gap-3 text-sm">
            {cann.serp.map((c) => <li key={`s-${c.keyword}`}><div className="flex flex-wrap items-center justify-between gap-2"><b>{c.keyword}</b><span className="text-xs text-[var(--muted)]">{x("Search results", "نتائج البحث")}</span></div>{c.pages.map((p) => <div key={p} className="break-all text-xs text-[var(--muted)]" dir="ltr">{p}</div>)}</li>)}
            {cann.searchConsole.map((c) => <li key={`g-${c.query}`}><div className="flex flex-wrap items-center justify-between gap-2"><b>{c.query}</b><span className="text-xs text-[var(--muted)]">Search Console</span></div>{c.pages.map((p) => <div key={p.page} className="break-all text-xs text-[var(--muted)]" dir="ltr">{p.page} · {p.impressions.toLocaleString(locale)}</div>)}</li>)}
          </ul>)}
      </div>

      {canWrite && data.mapping.length > 0 && (
        <div className="card text-sm" data-testid="brief-one">
          <h2 className="mb-2 font-medium">{x("Brief for one keyword", "ملخص لكلمة واحدة")}</h2>
          <div className="flex flex-wrap gap-2">{data.mapping.slice(0, 12).map((m) => <button key={m.keyword} type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => makeBrief(`k${m.keyword}`, m.keyword)}>{busy === `k${m.keyword}` ? x("Writing…", "جارٍ الكتابة…") : m.keyword}</button>)}</div>
        </div>)}
    </div>
  );
}
