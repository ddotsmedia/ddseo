"use client";
import { useState } from "react";
import { get, post, describeError } from "@/lib/client";

type Group = { theme: string; ideas: string[] };
type Angle = { angle: string; coverage: "all" | "none" | "some"; covered: number; of: number };

type Series = { surface: string; method: string; answers: number; sentiments: Record<string, number>; recommended: number; notRecommended: number; topDescriptors: { phrase: string; answers: number }[] };

export function AiTools({ org, project, ar, initial, perception }: { org: string; project: string; ar: boolean; perception: Series[] | null; initial: { groups: Group[] | null; keyword: string | null; angles: Angle[] | null } }) {
  const [groups, setGroups] = useState<Group[] | null>(initial.groups);
  const [angles, setAngles] = useState<Angle[] | null>(initial.angles);
  const [kw, setKw] = useState<string | null>(initial.keyword);
  const [series, setSeries] = useState<Series[] | null>(perception);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function longTail() {
    setBusy("lt"); setErr(null);
    const r = await post(`/api/projects/${project}/ai/long-tail`, org);
    setBusy(null);
    if (r.ok) setGroups(r.data.groups); else setErr(describeError(r.status, r.data));
  }
  async function perceive() {
    setBusy("pc"); setErr(null); setNote(null);
    const r = await post(`/api/projects/${project}/ai/perception`, org);
    if (!r.ok) { setBusy(null); setErr(describeError(r.status, r.data)); return; }
    setNote(ar ? `تم تحليل ${r.data.analysed} إجابة.` : `Analysed ${r.data.analysed} answers.`);
    const g = await get(`/api/projects/${project}/ai/perception`, org);
    setBusy(null);
    if (g) setSeries(g.series);
  }
  async function serp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy("sa"); setErr(null);
    const keyword = String(new FormData(e.currentTarget).get("keyword") ?? "").trim();
    const r = await post(`/api/projects/${project}/ai/serp-angles`, org, { keyword });
    setBusy(null);
    if (r.ok) { setAngles(r.data.angles); setKw(keyword); } else setErr(describeError(r.status, r.data));
  }
  const label = (c: Angle["coverage"]) => c === "all" ? (ar ? "الجميع يغطيه" : "Everyone covers it") : c === "none" ? (ar ? "لا أحد يغطيه — فرصة" : "Nobody covers it — a gap") : (ar ? "بعضهم يغطيه" : "Some cover it");
  return (
    <div className="grid gap-5">
      <p className="text-sm text-[var(--muted)]">{ar ? "اقتراحات مكتوبة بالذكاء الاصطناعي (للكلمات فقط). تحقق منها قبل الاستخدام." : "AI-written suggestions (words only). Check them before you use them."}</p>
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      <div className="card grid gap-3">
        <h2 className="font-medium">{ar ? "أفكار كلمات مفتاحية طويلة" : "Long-tail keyword ideas"}</h2>
        <p className="text-sm text-[var(--muted)]">{ar ? "تُبنى من كلماتك المتتبَّعة واستعلامات Search Console. لا تتضمن أحجام بحث." : "Built from your tracked keywords and Search Console queries. No search volumes are claimed."}</p>
        <button className="btn w-fit" disabled={busy !== null} onClick={longTail}>{ar ? "اقترح أفكارًا" : "Suggest ideas"}</button>
        {groups && (groups.length === 0 ? <p className="text-sm text-[var(--muted)]">{ar ? "لا أفكار جديدة." : "No new ideas."}</p> : groups.map((g) => (
          <div key={g.theme}><h3 className="text-sm font-medium">{g.theme}</h3><ul className="ms-5 list-disc text-sm">{g.ideas.map((i) => <li key={i}>{i}</li>)}</ul></div>
        )))}
      </div>
      <div className="card grid gap-3">
        <h2 className="font-medium">{ar ? "كيف يصف الذكاء الاصطناعي علامتك" : "How AI describes your brand"}</h2>
        <p className="text-sm text-[var(--muted)]">{ar ? "من إجابات الذكاء الاصطناعي التي تذكر علامتك. العبارات منسوخة حرفيًا من الإجابة، ولكل واجهة سلسلة منفصلة." : "From collected AI answers that mention your brand. Phrases are copied word for word from the answer. Each surface and method is its own series."}</p>
        <button className="btn w-fit" disabled={busy !== null} onClick={perceive}>{ar ? "حلّل الإجابات" : "Analyse answers"}</button>
        {note && <p role="status" className="text-sm text-[var(--muted)]">{note}</p>}
        {series === null ? <p className="text-sm text-[var(--muted)]">{ar ? "لا تحليل بعد." : "Nothing analysed yet."}</p> : series.map((s) => (
          <div key={s.surface + s.method} className="text-sm"><h3 className="font-medium">{s.surface} · {s.method === "ai_interface" ? (ar ? "واجهة الدردشة" : "chat interface") : (ar ? "واجهة النموذج" : "model API")} ({s.answers})</h3>
            <p className="text-[var(--muted)]">{Object.entries(s.sentiments).map(([k, v]) => `${k}: ${v}`).join(" · ")} · {ar ? "يوصي بك" : "recommends you"}: {s.recommended}/{s.answers}</p>
            <ul className="ms-5 list-disc">{s.topDescriptors.map((d) => <li key={d.phrase}>“{d.phrase}” ×{d.answers}</li>)}</ul></div>
        ))}
      </div>
      <div className="card grid gap-3">
        <h2 className="font-medium">{ar ? "زوايا نتائج البحث" : "SERP angles"}</h2>
        <p className="text-sm text-[var(--muted)]">{ar ? "من أفضل 10 نتائج محفوظة لكلمة متتبَّعة. يحسب النظام التغطية، وليس النموذج." : "From the stored top 10 results of a tracked keyword. DDSEO computes the coverage, not the model."}</p>
        <form onSubmit={serp} className="flex flex-wrap gap-2"><input name="keyword" required className="input" aria-label={ar ? "الكلمة المفتاحية" : "Keyword"} placeholder={ar ? "الكلمة المفتاحية" : "Tracked keyword"} /><button className="btn" disabled={busy !== null}>{ar ? "حلّل" : "Analyse"}</button></form>
        {angles && <div><h3 className="text-sm font-medium">{kw}</h3><ul className="grid gap-1 text-sm">{angles.map((a) => <li key={a.angle} className="flex justify-between gap-3 border-b border-[var(--border)] py-1"><span>{a.angle}</span><span className={a.coverage === "none" ? "font-medium" : "text-[var(--muted)]"}>{label(a.coverage)} ({a.covered}/{a.of})</span></li>)}</ul></div>}
      </div>
    </div>
  );
}
