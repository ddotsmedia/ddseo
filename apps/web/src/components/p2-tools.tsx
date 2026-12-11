"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { post } from "@/lib/client";
import { downloadFile } from "./p2-misc";
import { toast } from "./toast";

type Run = { id: string; status: string; pages_crawled: number; created_at: string };
const runLabel = (r: Run, locale: string) => `${new Date(r.created_at).toLocaleDateString(locale)} · ${r.pages_crawled}`;

/** Migration assistant: redirect map builder + pre/post crawl comparison + lost-traffic risks. */
export function MigrationTool({ org, project, locale, runs }: { org: string; project: string; locale: string; runs: Run[] }) {
  const x = bi(locale), done = runs.filter((r) => r.status === "completed");
  const [from, setFrom] = useState(done[1]?.id ?? ""), [to, setTo] = useState(done[0]?.id ?? ""), [pasted, setPasted] = useState(""), [busy, setBusy] = useState(false);
  type Row = { from: string; to: string | null; method: string; confidence: number; ambiguous: boolean };
  const [map, setMap] = useState<{ rows: Row[]; summary: { total: number; mapped: number; unmapped: number; needReview: number } } | null>(null);
  type Cmp = { diff: { lost: string[]; added: string[]; statusChanged: { url: string; before: number | null; after: number | null }[]; titleChanged: { url: string }[]; newlyNoindex: string[]; canonicalChanged: { url: string }[]; unchanged: number }; lostTraffic: { url: string; clicks: number; reason: string; target: string | null }[] | null; searchConsoleConnected: boolean; note: string };
  const [cmp, setCmp] = useState<Cmp | null>(null);
  const body = { fromRunId: from || undefined, toRunId: to || undefined, oldUrls: pasted.split("\n").map((s) => s.trim()).filter(Boolean) };
  async function build() { setBusy(true); const r = await post(`/api/projects/${project}/migration/redirect-map`, org, body); setBusy(false); if (r.ok) setMap(r.data); else toast(r.error ?? "", "error"); }
  async function compare() { setBusy(true); const r = await post(`/api/projects/${project}/migration/compare`, org, { beforeRunId: from, afterRunId: to }); setBusy(false); if (r.ok) setCmp(r.data); else toast(r.error ?? "", "error"); }
  const dl = (format: string, name: string) => downloadFile(`/api/projects/${project}/migration/redirect-map`, org, name, { method: "POST", body: { ...body, format } }).then((ok) => ok || toast(x("Could not build the file.", "تعذر إنشاء الملف."), "error"));
  const why: Record<string, string> = { missing_in_new_crawl: x("Missing from the new crawl", "غير موجودة في الزحف الجديد"), error_status: x("Now returns an error", "تعيد الآن خطأ"), noindex: x("Now noindex", "أصبحت noindex"), no_redirect_target: x("No redirect target found", "لا يوجد هدف للتحويل") };
  const sel = (v: string, set: (s: string) => void, label: string) => <label className="grid gap-1 text-sm">{label}<select className="input" value={v} onChange={(e) => set(e.target.value)}><option value="">—</option>{done.map((r) => <option key={r.id} value={r.id}>{runLabel(r, locale)} {x("pages", "صفحة")}</option>)}</select></label>;
  return (
    <div className="grid gap-4" data-testid="migration-tool">
      <section className="card grid gap-3">
        <h2 className="font-medium">{x("1. Choose the old and the new site", "1. اختر الموقع القديم والجديد")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Crawl the old site before you move (this project's crawls are listed), then crawl the new one. DDSEO matches each old page to the closest new page by address, title and content. You can also paste old addresses, one per line.", "افحص الموقع القديم قبل النقل (تظهر زحوفات هذا المشروع) ثم افحص الجديد. يطابق DDSEO كل صفحة قديمة بأقرب صفحة جديدة بحسب العنوان والعنوان الرئيسي والمحتوى. ويمكنك لصق عناوين قديمة، عنوان في كل سطر.")}</p>
        <div className="grid gap-2 sm:grid-cols-2">{sel(from, setFrom, x("Old site crawl (before)", "زحف الموقع القديم (قبل)"))}{sel(to, setTo, x("New site crawl (after)", "زحف الموقع الجديد (بعد)"))}</div>
        <textarea dir="ltr" className="input min-h-20" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="https://old.example.com/page" aria-label={x("Old addresses", "العناوين القديمة")} />
        <div className="flex flex-wrap gap-2"><button type="button" className="btn" disabled={busy || (!from && !pasted.trim())} onClick={build}>{x("Build the redirect map", "ابنِ خريطة التحويلات")}</button><button type="button" className="btn btn-ghost" disabled={busy || !from || !to} onClick={compare}>{x("Compare the two crawls", "قارن الزحفين")}</button></div>
        {done.length < 2 && <p className="text-xs text-[var(--muted)]">{x("You need two completed crawls to compare. Run a crawl from Site health.", "تحتاج زحفين مكتملين للمقارنة. شغّل زحفًا من صحة الموقع.")}</p>}
      </section>

      {map && (
        <section className="card grid gap-2" data-testid="redirect-map">
          <h2 className="font-medium">{x("Redirect map", "خريطة التحويلات")}</h2>
          <p className="text-sm">{x(`${map.summary.mapped} of ${map.summary.total} mapped, ${map.summary.needReview} to review, ${map.summary.unmapped} need a person.`, `${map.summary.mapped} من ${map.summary.total} مطابقة، ${map.summary.needReview} للمراجعة، ${map.summary.unmapped} تحتاج قرارًا بشريًا.`)}</p>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-ghost" onClick={() => dl("csv", "redirects.csv")}>CSV</button><button type="button" className="btn btn-ghost" onClick={() => dl("nginx", "redirects.conf")}>nginx</button><button type="button" className="btn btn-ghost" onClick={() => dl("apache", "redirects.htaccess")}>Apache</button></div>
          <p className="text-xs text-[var(--muted)]">{x("DDSEO never changes your site. The nginx and Apache files contain only confident matches; check every line before you use them.", "لا يغيّر DDSEO موقعك أبدًا. ملفا nginx وApache يحتويان المطابقات الواثقة فقط؛ راجع كل سطر قبل استخدامه.")}</p>
          <div className="overflow-x-auto"><table className="w-full text-start text-sm" data-testid="redirect-table"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Old address", "العنوان القديم")}</th><th className="p-2 text-start">{x("New address", "العنوان الجديد")}</th><th className="p-2 text-start">{x("Match", "المطابقة")}</th></tr></thead>
            <tbody>{map.rows.slice(0, 300).map((r) => <tr key={r.from} className="border-b border-[var(--border)]"><td dir="ltr" className="break-all p-2">{r.from}</td><td dir="ltr" className="break-all p-2">{r.to ?? x("— needs a person —", "— يحتاج قرارًا —")}</td><td className="p-2">{r.to ? `${Math.round(r.confidence * 100)}%${r.ambiguous ? ` · ${x("check", "راجع")}` : ""}` : "—"}</td></tr>)}</tbody></table></div>
        </section>)}

      {cmp && (
        <section className="card grid gap-3" data-testid="crawl-compare">
          <h2 className="font-medium">{x("Before and after", "قبل وبعد")}</h2>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            <li>{x(`Pages missing from the new site: ${cmp.diff.lost.length}`, `صفحات غائبة عن الموقع الجديد: ${cmp.diff.lost.length}`)}</li><li>{x(`New pages: ${cmp.diff.added.length}`, `صفحات جديدة: ${cmp.diff.added.length}`)}</li>
            <li>{x(`Status code changed: ${cmp.diff.statusChanged.length}`, `تغيّر رمز الحالة: ${cmp.diff.statusChanged.length}`)}</li><li>{x(`Title changed: ${cmp.diff.titleChanged.length}`, `تغيّر العنوان: ${cmp.diff.titleChanged.length}`)}</li>
            <li>{x(`Now noindex: ${cmp.diff.newlyNoindex.length}`, `أصبحت noindex: ${cmp.diff.newlyNoindex.length}`)}</li><li>{x(`Canonical changed: ${cmp.diff.canonicalChanged.length}`, `تغيّر canonical: ${cmp.diff.canonicalChanged.length}`)}</li>
          </ul>
          <h3 className="text-sm font-medium">{x("Lost-traffic risk list", "قائمة مخاطر فقدان الزيارات")}</h3>
          {cmp.lostTraffic === null ? <p className="text-sm text-[var(--muted)]">{cmp.note}</p> : cmp.lostTraffic.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("No page with search clicks is at risk.", "لا توجد صفحة ذات نقرات بحث معرّضة للخطر.")}</p> : (
            <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-2 text-start">{x("Page", "الصفحة")}</th><th className="p-2 text-start">{x("Clicks", "النقرات")}</th><th className="p-2 text-start">{x("Why", "السبب")}</th></tr></thead><tbody>{cmp.lostTraffic.map((r) => <tr key={r.url} className="border-b border-[var(--border)]"><td dir="ltr" className="break-all p-2">{r.url}</td><td className="p-2 tabular-nums">{r.clicks}</td><td className="p-2">{why[r.reason] ?? r.reason}</td></tr>)}</tbody></table></div>)}
          {cmp.lostTraffic !== null && <p className="text-xs text-[var(--muted)]">{cmp.note}</p>}
        </section>)}
    </div>
  );
}

type Item = { id: string; status: "pass" | "fail" | "info" | "unknown"; title: { en: string; ar: string }; detail: { en: string; ar: string }; items?: string[] };
/** Content checker: a checklist for a draft or a page. Deliberately no score. */
export function ContentChecker({ org, locale }: { org: string; locale: string }) {
  const x = bi(locale), L = locale === "ar" ? "ar" : "en";
  const [text, setText] = useState(""), [url, setUrl] = useState(""), [rivals, setRivals] = useState(""), [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ items: Item[]; summary: { title: string | null; words: number }; competitorsRead: number; note: string } | null>(null);
  async function run(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const comp = rivals.split("\n").map((s) => s.trim()).filter(Boolean);
    const r = await post("/api/content-check", org, url.trim() ? { url: url.trim(), competitorUrls: comp } : { text, competitorUrls: comp });
    setBusy(false); if (r.ok) setRes(r.data); else toast(r.error ?? "", "error");
  }
  const mark: Record<string, [string, string]> = { pass: ["chip chip-pass", x("OK", "جيد")], fail: ["chip chip-fail", x("Fix", "أصلح")], info: ["chip chip-neutral", x("Note", "ملاحظة")], unknown: ["chip chip-neutral", x("Not checked", "لم يُفحص")] };
  return (
    <div className="grid gap-4" data-testid="content-checker">
      <form onSubmit={run} className="card grid gap-3">
        <label className="grid gap-1 text-sm">{x("Paste your draft (use # for headings) or give a page address", "الصق مسودتك (استخدم # للعناوين) أو أدخل عنوان صفحة")}
          <textarea className="input min-h-40" value={text} onChange={(e) => setText(e.target.value)} placeholder={x("# Main heading\n\nOpening paragraph…\n\n## A question your reader asks?\n\nShort answer…", "# العنوان الرئيسي\n\nالفقرة الافتتاحية…\n\n## سؤال يطرحه القارئ؟\n\nإجابة قصيرة…")} aria-label={x("Draft", "المسودة")} /></label>
        <label className="grid gap-1 text-sm">{x("or a page address", "أو عنوان صفحة")}<input dir="ltr" type="url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/blog/post" /></label>
        <label className="grid gap-1 text-sm">{x("Pages that rank for this topic (optional, up to 3, one per line)", "صفحات تتصدر هذا الموضوع (اختياري، حتى 3، واحدة في كل سطر)")}<textarea dir="ltr" className="input min-h-16" value={rivals} onChange={(e) => setRivals(e.target.value)} placeholder="https://competitor.com/guide" /></label>
        <button className="btn w-fit" disabled={busy || (!text.trim() && !url.trim())}>{busy ? x("Checking…", "جارٍ الفحص…") : x("Check", "افحص")}</button>
      </form>
      {res && (
        <section className="card grid gap-2" data-testid="content-result">
          <h2 className="font-medium">{res.summary.title ?? x("Your draft", "مسودتك")} <span className="text-sm font-normal text-[var(--muted)]">· {res.summary.words} {x("words", "كلمة")}</span></h2>
          <ul className="grid gap-2">{res.items.map((i) => <li key={i.id} className="rounded border border-[var(--border)] p-3 text-sm"><div className="flex items-center gap-2"><span className={mark[i.status]![0]}>{mark[i.status]![1]}</span><b>{i.title[L]}</b></div><p className="mt-1">{i.detail[L]}</p>{i.items && i.items.length > 0 && <p className="mt-1 text-[var(--muted)]" dir="auto">{i.items.join(" · ")}</p>}</li>)}</ul>
          <p className="text-xs text-[var(--muted)]">{x("A checklist, not a score: each item says what to look at; you decide what fits your page.", "قائمة تحقق وليست درجة: كل بند يوضح ما تنظر إليه، وأنت تقرر ما يناسب صفحتك.")}</p>
        </section>)}
    </div>
  );
}

type Opp = { keyword: string; position: number; demand: number; basis: string; extraClicksLow: number; extraClicksHigh: number; url: string | null; hasAction: boolean };
export type OppData = { methodology: { en: string; ar: string }; items: Opp[]; unsized: { keyword: string; position: number }[]; sources: { searchConsole: boolean; rankTracker: boolean } };
/** Opportunity sizing: estimated extra clicks if a keyword reached positions 1-3. Always labelled estimated, with the method one click away. */
export function OpportunityList({ org, project, locale, data }: { org: string; project: string; locale: string; data: OppData }) {
  const x = bi(locale), router = useRouter(), L = locale === "ar" ? "ar" : "en";
  async function add(o: Opp) { const r = await post(`/api/projects/${project}/opportunities/action`, org, { keyword: o.keyword, extraClicksLow: o.extraClicksLow, extraClicksHigh: o.extraClicksHigh }); if (r.ok) { toast(x("Added to the actions board", "أُضيفت إلى لوحة الإجراءات")); router.refresh(); } else toast(r.error ?? "", "error"); }
  return (
    <div className="grid gap-4" data-testid="opportunities">
      <section className="card"><span className="chip chip-needs">{x("Estimated", "تقديري")}</span> <span className="text-sm">{x("Extra monthly clicks if the keyword moved up to positions 3 to 1. Not a promise.", "نقرات شهرية إضافية إذا ارتفعت الكلمة إلى المراكز 3 إلى 1. وليست وعدًا.")}</span>
        <details className="mt-2 text-sm"><summary className="cursor-pointer text-[var(--accent)]">{x("How this is estimated", "كيف يُحسب هذا التقدير")}</summary><p className="mt-1 text-[var(--muted)]">{data.methodology[L]}</p></details></section>
      {data.items.length === 0 ? <p className="card text-sm text-[var(--muted)]" data-testid="opp-empty">{data.sources.searchConsole || data.sources.rankTracker ? x("No keyword below position 3 has demand data yet.", "لا توجد كلمة دون المركز 3 لها بيانات طلب بعد.") : x("Connect Search Console or track keywords to see opportunities.", "اربط Search Console أو تتبّع كلمات لترى الفرص.")}</p> : (
        <div className="card overflow-x-auto p-0"><table className="w-full text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{x("Keyword", "الكلمة")}</th><th className="p-3 text-start">{x("Position", "المركز")}</th><th className="p-3 text-start">{x("Monthly demand", "الطلب الشهري")}</th><th className="p-3 text-start">{x("Estimated extra clicks", "النقرات الإضافية المقدّرة")}</th><th className="p-3" /></tr></thead>
          <tbody>{data.items.map((o) => <tr key={o.keyword} className="border-b border-[var(--border)]"><td className="p-3" dir="auto">{o.keyword}</td><td className="p-3 tabular-nums">{o.position}</td><td className="p-3 tabular-nums">{o.demand.toLocaleString(locale)} <span className="text-xs text-[var(--muted)]">({o.basis === "search_console" ? x("impressions", "ظهور") : x("search volume", "حجم البحث")})</span></td><td className="p-3 tabular-nums">{o.extraClicksLow.toLocaleString(locale)} – {o.extraClicksHigh.toLocaleString(locale)}</td><td className="p-3">{o.hasAction ? <span className="text-xs text-[var(--muted)]">{x("On the board", "على اللوحة")}</span> : <button type="button" className="btn btn-ghost" onClick={() => add(o)}>{x("Add as action", "أضف كإجراء")}</button>}</td></tr>)}</tbody></table></div>)}
      {data.unsized.length > 0 && <p className="text-xs text-[var(--muted)]">{x(`${data.unsized.length} tracked keyword(s) below position 3 have no demand data, so they are not sized: ${data.unsized.slice(0, 8).map((u) => u.keyword).join(", ")}`, `${data.unsized.length} كلمة متتبَّعة دون المركز 3 بلا بيانات طلب فلم تُقدَّر: ${data.unsized.slice(0, 8).map((u) => u.keyword).join("، ")}`)}</p>}
    </div>
  );
}

export type WatchData = { competitors: string[]; lastRunAt: string | null; lastStatus: string | null; newPages: { domain: string; count: number; sample: string[] }[]; rankJumps: { keyword: string; domain: string; from: number | null; to: number | null; kind: string }[]; citations: { domain: string; count: number; surfaces: string[] }[] };
/** Competitor watch: new competitor pages, rank jumps and new AI citations; the same section goes into the weekly email. */
export function CompetitorWatchView({ org, project, locale, data }: { org: string; project: string; locale: string; data: WatchData }) {
  const x = bi(locale), router = useRouter(), [busy, setBusy] = useState(false);
  async function run() { setBusy(true); const r = await post(`/api/projects/${project}/competitor-watch/run`, org, {}); setBusy(false); if (r.ok) { toast(x(`Checked ${r.data.domains} competitor sitemap(s): ${r.data.added} new page(s).`, `تم فحص ${r.data.domains} خريطة موقع: ${r.data.added} صفحة جديدة.`)); router.refresh(); } else toast(r.error ?? "", "error"); }
  const kind: Record<string, string> = { entered_top3: x("entered the top 3", "دخل أول 3"), entered_top10: x("entered the top 10", "دخل أول 10"), dropped_out: x("dropped out of the top 10", "خرج من أول 10"), jump_up: x("moved up", "صعد"), jump_down: x("moved down", "نزل") };
  return (
    <div className="grid gap-4" data-testid="competitor-watch">
      <section className="card grid gap-2">
        <p className="text-sm text-[var(--muted)]">{x("Once a week DDSEO reads each competitor's public sitemap for new pages, compares their positions between two rank checks, and looks for new AI answers that cite them. The same summary goes into your weekly email.", "مرة أسبوعيًا يقرأ DDSEO خريطة موقع كل منافس بحثًا عن صفحات جديدة، ويقارن مراكزهم بين فحصين، ويبحث عن إجابات ذكاء اصطناعي جديدة تذكرهم. ويدخل الملخص نفسه في بريدك الأسبوعي.")}</p>
        {data.competitors.length === 0 ? <p className="text-sm">{x("Add competitors on the AI visibility > Competitors tab first.", "أضف منافسين من تبويب المنافسون في الظهور بالذكاء الاصطناعي أولًا.")}</p> : <div className="flex flex-wrap items-center gap-2"><button type="button" className="btn" disabled={busy} onClick={run}>{x("Check competitor sitemaps now", "افحص خرائط مواقع المنافسين الآن")}</button><span className="text-xs text-[var(--muted)]">{data.competitors.join(", ")} · {x("last check", "آخر فحص")}: {data.lastRunAt ? new Date(data.lastRunAt).toLocaleString(locale) : "—"}{data.lastStatus === "unreadable" ? ` · ${x("sitemaps could not be read", "تعذرت قراءة خرائط المواقع")}` : ""}</span></div>}
      </section>
      <section className="card"><h2 className="font-medium">{x("New pages this week", "صفحات جديدة هذا الأسبوع")}</h2>{data.newPages.length === 0 ? <p className="mt-1 text-sm text-[var(--muted)]">{x("None found. The first check only records what already exists.", "لم يُعثر على شيء. الفحص الأول يسجل ما هو موجود فقط.")}</p> : <ul className="mt-1 grid gap-1 text-sm">{data.newPages.map((p) => <li key={p.domain}><b>{p.domain}</b>: {p.count} {x("new", "جديدة")} <span dir="ltr" className="text-[var(--muted)]">{p.sample[0]}</span></li>)}</ul>}</section>
      <section className="card"><h2 className="font-medium">{x("Ranking moves", "تحركات الترتيب")}</h2>{data.rankJumps.length === 0 ? <p className="mt-1 text-sm text-[var(--muted)]">{x("No competitor moved noticeably between the last two checks.", "لم يتحرك أي منافس بشكل ملحوظ بين آخر فحصين.")}</p> : <ul className="mt-1 grid gap-1 text-sm">{data.rankJumps.map((j, i) => <li key={i}><b>{j.domain}</b> {kind[j.kind] ?? j.kind} · "{j.keyword}": {j.from ?? x("not in results", "خارج النتائج")} → {j.to ?? x("not in results", "خارج النتائج")}</li>)}</ul>}</section>
      <section className="card"><h2 className="font-medium">{x("New AI citations", "اقتباسات جديدة في الذكاء الاصطناعي")}</h2>{data.citations.length === 0 ? <p className="mt-1 text-sm text-[var(--muted)]">{x("No competitor appeared as a new source this week.", "لم يظهر منافس كمصدر جديد هذا الأسبوع.")}</p> : <ul className="mt-1 grid gap-1 text-sm">{data.citations.map((c) => <li key={c.domain}><b>{c.domain}</b>: {c.count} {x("new answer(s)", "إجابة جديدة")} ({c.surfaces.join(", ")})</li>)}</ul>}</section>
    </div>
  );
}

export type VariantData = { brand: string; existing: { alias: string; script: string }[]; suggestions: { alias: string; script: string; reason: string }[]; note: string };
/** Arabic-first: transliterated brand spellings for AI tracking and keywords. Suggestions are generated; the person confirms. */
export function BrandVariants({ org, project, locale, data }: { org: string; project: string; locale: string; data: VariantData }) {
  const x = bi(locale), router = useRouter();
  const [pick, setPick] = useState<Set<string>>(new Set()), [kw, setKw] = useState(true), [busy, setBusy] = useState(false);
  const toggle = (a: string) => setPick((p) => { const n = new Set(p); if (n.has(a)) n.delete(a); else n.add(a); return n; });
  async function save() {
    setBusy(true); const r = await post(`/api/projects/${project}/brand-variants/accept`, org, { brand: data.brand, aliases: data.suggestions.filter((s) => pick.has(s.alias)).map((s) => ({ alias: s.alias, script: s.script })), trackKeywords: kw }); setBusy(false);
    if (r.ok) { toast(x(`Added ${r.data.aliasesAdded} spelling(s) and ${r.data.keywordsAdded} keyword(s).`, `أُضيف ${r.data.aliasesAdded} كتابة و${r.data.keywordsAdded} كلمة.`)); setPick(new Set()); router.refresh(); } else toast(r.error ?? "", "error");
  }
  return (
    <section className="card grid gap-2" data-testid="brand-variants">
      <h2 className="font-medium">{x("Brand spellings (Arabic and Latin)", "كتابات العلامة (عربي ولاتيني)")}</h2>
      <p className="text-sm text-[var(--muted)]">{x(`People write "${data.brand}" in different ways, in Arabic and in Latin letters. Accept the spellings your customers really use: AI answers that use them count as mentions, and matching keywords can be tracked.`, `يكتب الناس "${data.brand}" بطرق مختلفة بالعربية وبالأحرف اللاتينية. اقبل الكتابات التي يستخدمها عملاؤك فعلًا: تُحتسب إجابات الذكاء الاصطناعي التي تستخدمها كذكر، ويمكن تتبّع الكلمات المطابقة.`)}</p>
      {data.existing.length > 0 && <p className="text-sm" dir="auto">{x("Already matched: ", "مطابَق حاليًا: ")}{data.existing.map((e) => e.alias).join(" · ")}</p>}
      {data.suggestions.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("No new spelling to suggest.", "لا توجد كتابة جديدة للاقتراح.")}</p> : (
        <>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">{data.suggestions.map((s) => <li key={s.alias}><label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={pick.has(s.alias)} onChange={() => toggle(s.alias)} /><span dir="auto" className="font-medium">{s.alias}</span><span className="text-xs text-[var(--muted)]">{s.reason}</span></label></li>)}</ul>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={kw} onChange={(e) => setKw(e.target.checked)} />{x("Also track my keywords that contain the brand with these spellings", "تتبّع أيضًا كلماتي التي تحوي العلامة بهذه الكتابات")}</label>
          <button type="button" className="btn w-fit" disabled={busy || pick.size === 0} onClick={save}>{x("Add the chosen spellings", "أضف الكتابات المختارة")}</button>
        </>)}
      <p className="text-xs text-[var(--muted)]">{data.note}</p>
    </section>
  );
}
