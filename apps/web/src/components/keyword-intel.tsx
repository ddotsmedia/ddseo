"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { del, post } from "@/lib/client";
import { downloadFile } from "./p2-misc";
import { toast } from "./toast";

type Market = { code: string; name: { en: string; ar: string } };
export type Info = { sample: boolean; domain: string | null; rivals: string[]; markets: Market[]; queries: { id: string; kind: string; label: string; params: Record<string, any> }[] };
export type ListRow = { id: string; name: string; market: string; items: number };
type Idea = { keyword: string; kind: string; volume: number | null; kd: number | null; intent: string | null; cpc: number | null; trend: (number | null)[] | null; serpFeatures: string[]; via?: string };
type Ranked = { keyword: string; position: number; url: string | null; volume: number | null; kd: number | null; intent: string | null };
type Picked = { keyword: string; volume: number | null; kd: number | null; intent: string | null; cpc: number | null };
const dash = "—";
const n = (v: number | null | undefined, l: string) => (v === null || v === undefined ? dash : v.toLocaleString(l));
const NOANS = (x: ReturnType<typeof bi>, status: string) => (status === "no_data" ? x("Nothing found for this search.", "لا توجد نتائج لهذا البحث.") : x("The data provider could not answer right now. Try again shortly.", "تعذّر على مزوّد البيانات الرد الآن. حاول لاحقًا."));

/** "Sample data" (recorded fixtures, no DataForSEO key yet) and the estimate label every number here carries. */
function Labels({ info, locale }: { info: Info; locale: string }) {
  const x = bi(locale);
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
      {info.sample && <span className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-2 py-0.5 text-[var(--warn)]" data-testid="sample-badge">{x("Sample data", "بيانات تجريبية")}</span>}
      <span className="rounded border border-[var(--border)] px-2 py-0.5">{x("Estimate", "تقدير")}</span>
      <span>{x("Source: DataForSEO Labs. Numbers are provider estimates, not measured by DDSEO.", "المصدر: DataForSEO Labs. الأرقام تقديرات من المزوّد وليست قياسًا من DDSEO.")}</span>
    </p>
  );
}
function MarketSelect({ info, value, set, locale }: { info: Info; value: string; set: (v: string) => void; locale: string }) {
  const x = bi(locale);
  return <label className="grid gap-1 text-sm">{x("Country", "الدولة")}<select className="input" value={value} onChange={(e) => set(e.target.value)}>{info.markets.map((m) => <option key={m.code} value={m.code}>{m.name[locale === "ar" ? "ar" : "en"]}</option>)}</select></label>;
}
function SavedSearches({ info, kind, org, project, locale, onLoad, params, label }: { info: Info; kind: string; org: string; project: string; locale: string; onLoad: (p: Record<string, any>) => void; params: () => Record<string, any>; label: string }) {
  const x = bi(locale), router = useRouter();
  const mine = info.queries.filter((q) => q.kind === kind);
  async function save() { const r = await post(`/api/projects/${project}/keyword-intel/queries`, org, { kind, label: label.trim().slice(0, 120), params: params() }); if (r.ok) { toast(x("Search saved.", "تم حفظ البحث."), "ok"); router.refresh(); } else toast(r.error ?? "", "error"); }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="saved-searches">
      <button className="btn btn-ghost" type="button" onClick={save} disabled={!label.trim()}>{x("Save this search", "احفظ هذا البحث")}</button>
      {mine.map((q) => <span key={q.id} className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5"><button type="button" className="underline" onClick={() => onLoad(q.params)}>{q.label}</button><button type="button" aria-label={x("Delete saved search", "احذف البحث المحفوظ")} onClick={async () => { await del(`/api/projects/${project}/keyword-intel/queries/${q.id}`, org); router.refresh(); }}>×</button></span>)}
    </div>
  );
}
/** Adds the picked keywords (with the metrics shown) to an existing list or a new one. */
function SaveToList({ lists, picked, org, project, market, locale }: { lists: ListRow[]; picked: Picked[]; org: string; project: string; market: string; locale: string }) {
  const x = bi(locale), router = useRouter();
  const [target, setTarget] = useState(lists[0]?.id ?? ""), [name, setName] = useState("");
  async function go() {
    let id = target;
    if (!id) { const c = await post(`/api/projects/${project}/keyword-lists`, org, { name, market }); if (!c.ok) return toast(c.error ?? "", "error"); id = c.data.id; }
    const r = await post(`/api/projects/${project}/keyword-lists/${id}/items`, org, { items: picked });
    if (r.ok) { toast(x(`${r.data.added} added, ${r.data.skipped} already in the list.`, `أُضيفت ${r.data.added}، و${r.data.skipped} موجودة مسبقًا.`), "ok"); router.refresh(); } else toast(r.error ?? "", "error");
  }
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm" data-testid="save-to-list">
      <label className="grid gap-1">{x("Add selected to list", "أضف المحدد إلى قائمة")}<select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.items})</option>)}<option value="">{x("New list…", "قائمة جديدة…")}</option></select></label>
      {!target && <input className="input" placeholder={x("List name", "اسم القائمة")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}
      <button className="btn" type="button" disabled={!picked.length || (!target && !name.trim())} onClick={go}>{x(`Add ${picked.length}`, `أضف ${picked.length}`)}</button>
    </div>
  );
}
function BriefButton({ keyword, org, project, locale }: { keyword: string; org: string; project: string; locale: string }) {
  const x = bi(locale);
  return <button type="button" className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={async () => { const r = await post(`/api/projects/${project}/ai/brief`, org, { keyword }); toast(r.ok ? x("Brief created. Open AI suggestions to read it.", "تم إنشاء الملخص. افتح اقتراحات الذكاء الاصطناعي لقراءته.") : (r.error ?? ""), r.ok ? "ok" : "error"); }}>{x("Create brief", "أنشئ ملخصًا")}</button>;
}
const INTENT: Record<string, [string, string]> = { informational: ["Learn", "معرفة"], navigational: ["Find a site", "وصول لموقع"], commercial: ["Compare", "مقارنة"], transactional: ["Buy", "شراء"] };
const intentLabel = (i: string | null, l: string) => (i ? (INTENT[i] ?? [i, i])[l === "ar" ? 1 : 0] : dash);
const KIND: Record<string, [string, string]> = { idea: ["Idea", "فكرة"], related: ["Related", "ذو صلة"], question: ["Question", "سؤال"] };
const spark = (t: (number | null)[] | null) => { const v = (t ?? []).filter((q): q is number => q !== null); if (v.length < 2) return dash; const a = v[0]!, b = v[v.length - 1]!; return b > a * 1.15 ? "↑" : b < a * 0.85 ? "↓" : "→"; };
const csvFail = (x: ReturnType<typeof bi>) => (ok: boolean) => { if (!ok) toast(x("Could not build the file.", "تعذّر إنشاء الملف."), "error"); };
const toggle = (set: (f: (s: Set<string>) => Set<string>) => void, k: string) => (e: { target: { checked: boolean } }) => set((s) => { const c = new Set(s); if (e.target.checked) c.add(k); else c.delete(k); return c; });

// ---------------------------------------------------------------- K1 explorer
export function KeywordExplorer({ org, project, locale, info, lists }: { org: string; project: string; locale: string; info: Info; lists: ListRow[] }) {
  const x = bi(locale), l = locale;
  const [seed, setSeed] = useState(""), [market, setMarket] = useState("AE"), [lang, setLang] = useState(l === "ar" ? "ar" : "en"), [variants, setVariants] = useState(true);
  const [f, setF] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ status: string; total: number; ideas: Idea[] | null; seeds: { text: string; via: string | null }[] } | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const setFv = (k: string) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  const nn = (k: string) => (f[k] !== undefined && f[k] !== "" && Number.isFinite(Number(f[k])) ? Number(f[k]) : undefined);
  const list = (k: string) => (f[k] ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const body = () => ({ seed, market, lang, variants, filters: { minVolume: nn("minVolume"), maxKd: nn("maxKd"), minWords: nn("minWords"), maxWords: nn("maxWords"), intents: f.intent ? [f.intent] : undefined, kinds: f.kind ? [f.kind] : undefined, include: list("include"), exclude: list("exclude"), serpFeature: f.feature || undefined, trend: f.trend || undefined } });
  const load = (p: Record<string, any>) => { setSeed(p.seed ?? ""); setMarket(p.market ?? "AE"); setLang(p.lang ?? "en"); setVariants(p.variants !== false); setF(p.f ?? {}); };
  async function run() { setBusy(true); setErr(null); setSel(new Set()); const r = await post(`/api/projects/${project}/keyword-intel/explore`, org, body()); setBusy(false); if (r.ok) setRes(r.data); else setErr(r.error ?? ""); }
  const rows = res?.ideas ?? [];
  const picked: Picked[] = rows.filter((i) => sel.has(i.keyword)).map(({ keyword, volume, kd, intent, cpc }) => ({ keyword, volume, kd, intent, cpc }));
  const sort = "text-start";
  return (
    <div className="grid gap-4" data-testid="keyword-explorer">
      <Labels info={info} locale={l} />
      <form className="card grid gap-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <label className="grid gap-1 text-sm">{x("A keyword, a web address, or a name (Arabic or English)", "كلمة مفتاحية أو عنوان موقع أو اسم (بالعربية أو الإنجليزية)")}<input className="input" required maxLength={200} value={seed} onChange={(e) => setSeed(e.target.value)} placeholder={x("dental clinic, or https://example.com", "عيادة أسنان، أو https://example.com")} data-testid="seed" /></label>
        <div className="flex flex-wrap items-end gap-3">
          <MarketSelect info={info} value={market} set={setMarket} locale={l} />
          <label className="grid gap-1 text-sm">{x("Language", "اللغة")}<select className="input" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="ar">العربية</option></select></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={variants} onChange={(e) => setVariants(e.target.checked)} />{x("Also try Arabic/English spellings of the seed", "جرّب أيضًا التهجئة العربية/الإنجليزية للكلمة")}</label>
        </div>
        <details className="text-sm"><summary className="cursor-pointer">{x("Filters", "عوامل التصفية")}</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-4">
            <label className="grid gap-1">{x("Searches a month, at least", "عمليات البحث شهريًا، على الأقل")}<input className="input" inputMode="numeric" value={f.minVolume ?? ""} onChange={setFv("minVolume")} /></label>
            <label className="grid gap-1">{x("How hard to rank, at most (0-100)", "صعوبة الترتيب، بحد أقصى (0-100)")}<input className="input" inputMode="numeric" value={f.maxKd ?? ""} onChange={setFv("maxKd")} /></label>
            <label className="grid gap-1">{x("Words, at least", "عدد الكلمات، على الأقل")}<input className="input" inputMode="numeric" value={f.minWords ?? ""} onChange={setFv("minWords")} /></label>
            <label className="grid gap-1">{x("Words, at most", "عدد الكلمات، بحد أقصى")}<input className="input" inputMode="numeric" value={f.maxWords ?? ""} onChange={setFv("maxWords")} /></label>
            <label className="grid gap-1">{x("What people want", "ماذا يريد الناس")}<select className="input" value={f.intent ?? ""} onChange={setFv("intent")}><option value="">{x("Any", "أي")}</option>{Object.entries(INTENT).map(([k, v]) => <option key={k} value={k}>{v[l === "ar" ? 1 : 0]}</option>)}</select></label>
            <label className="grid gap-1">{x("Type", "النوع")}<select className="input" value={f.kind ?? ""} onChange={setFv("kind")}><option value="">{x("All", "الكل")}</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v[l === "ar" ? 1 : 0]}</option>)}</select></label>
            <label className="grid gap-1">{x("Special results", "نتائج خاصة")}<select className="input" value={f.feature ?? ""} onChange={setFv("feature")}><option value="">{x("Any", "أي")}</option>{["featured_snippet", "people_also_ask", "ai_overview", "local_pack", "video", "images"].map((k) => <option key={k} value={k}>{k.replace(/_/g, " ")}</option>)}</select></label>
            <label className="grid gap-1">{x("Trend", "الاتجاه")}<select className="input" value={f.trend ?? ""} onChange={setFv("trend")}><option value="">{x("Any", "أي")}</option><option value="rising">{x("Rising", "صاعد")}</option><option value="falling">{x("Falling", "هابط")}</option></select></label>
            <label className="grid gap-1 sm:col-span-2">{x("Must include (comma separated)", "يجب أن تتضمن (مفصولة بفواصل)")}<input className="input" value={f.include ?? ""} onChange={setFv("include")} /></label>
            <label className="grid gap-1 sm:col-span-2">{x("Must not include", "يجب ألا تتضمن")}<input className="input" value={f.exclude ?? ""} onChange={setFv("exclude")} /></label>
          </div></details>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={busy || !seed.trim()}>{busy ? x("Searching…", "جارٍ البحث…") : x("Find keywords", "ابحث عن كلمات")}</button>
          {err && <span role="alert" className="text-sm text-[var(--danger)]">{err}</span>}
        </div>
        <SavedSearches info={info} kind="explore" org={org} project={project} locale={l} label={seed} params={() => ({ seed, market, lang, variants, f })} onLoad={load} />
      </form>
      {res && !res.ideas && <p className="text-sm text-[var(--muted)]" data-testid="explorer-empty">{NOANS(x, res.status)}</p>}
      {res?.ideas && (
        <div className="card grid gap-3" data-testid="explorer-results">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x(`${rows.length} of ${res.total} keywords`, `${rows.length} من ${res.total} كلمة`)}</h2>
            <button className="btn btn-ghost" type="button" onClick={() => downloadFile(`/api/projects/${project}/keyword-intel/explore`, org, "keyword-ideas.csv", { method: "POST", body: { ...body(), format: "csv" } }).then(csvFail(x))}>CSV</button></div>
          {res.seeds.length > 1 && <p className="text-xs text-[var(--muted)]">{x("Also searched: ", "بُحث أيضًا عن: ")}{res.seeds.slice(1).map((s) => s.text).join(" · ")}</p>}
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-[var(--muted)]"><th></th><th className={sort}>{x("Keyword", "الكلمة")}</th><th>{x("Type", "النوع")}</th><th title={x("Estimated searches per month", "عمليات البحث الشهرية المقدّرة")}>{x("Searches/mo", "بحث/شهر")}</th><th title={x("0 easy to 100 very hard", "0 سهل إلى 100 صعب جدًا")}>{x("How hard", "الصعوبة")}</th><th>{x("Wants to", "الهدف")}</th><th>CPC</th><th>{x("Trend", "الاتجاه")}</th><th>{x("Special results", "نتائج خاصة")}</th><th></th></tr></thead>
            <tbody>{rows.map((i) => (
              <tr key={i.keyword} className="border-t border-[var(--border)]"><td><input type="checkbox" aria-label={i.keyword} checked={sel.has(i.keyword)} onChange={toggle(setSel, i.keyword)} /></td>
                <td>{i.keyword}{i.via && <span className="ms-1 text-xs text-[var(--muted)]">({x("spelling", "تهجئة")})</span>}</td><td>{KIND[i.kind]?.[l === "ar" ? 1 : 0] ?? i.kind}</td><td>{n(i.volume, l)}</td><td>{n(i.kd, l)}</td><td>{intentLabel(i.intent, l)}</td><td>{n(i.cpc, l)}</td><td>{spark(i.trend)}</td><td className="text-xs">{i.serpFeatures.map((s) => s.replace(/_/g, " ")).join(", ") || dash}</td><td><BriefButton keyword={i.keyword} org={org} project={project} locale={l} /></td></tr>))}</tbody></table></div>
          <SaveToList lists={lists} picked={picked} org={org} project={project} market={market} locale={l} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- K2 domain overview
type DomRes = { domain: string; status: string; overview: { keywords: number; trafficEstimate: number | null; methodology: string; topPages: { url: string; keywords: number; estimatedTraffic: number | null }[]; positions: { top3: number; top10: number; top20: number; rest: number } } | null; keywords: Ranked[] | null; competitors: { domain: string; sharedKeywords: number }[] | null };
export function DomainOverview({ org, project, locale, info }: { org: string; project: string; locale: string; info: Info }) {
  const x = bi(locale), l = locale;
  const [domain, setDomain] = useState(""), [market, setMarket] = useState("AE"), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [res, setRes] = useState<DomRes | null>(null);
  const body = { domain, market, lang: l === "ar" ? "ar" : "en" };
  async function run() { setBusy(true); setErr(null); const r = await post(`/api/projects/${project}/keyword-intel/domain`, org, body); setBusy(false); if (r.ok) setRes(r.data); else setErr(r.error ?? ""); }
  const o = res?.overview;
  return (
    <div className="grid gap-4" data-testid="domain-overview">
      <Labels info={info} locale={l} />
      <form className="card flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <label className="grid gap-1 text-sm">{x("Any website", "أي موقع")}<input className="input" required value={domain} onChange={(e) => setDomain(e.target.value)} placeholder={info.domain ?? "example.com"} data-testid="domain-input" /></label>
        <MarketSelect info={info} value={market} set={setMarket} locale={l} />
        <button className="btn" disabled={busy || !domain.trim()}>{busy ? x("Loading…", "جارٍ التحميل…") : x("Show overview", "اعرض النظرة العامة")}</button>
        {info.domain && <button type="button" className="btn btn-ghost" onClick={() => setDomain(info.domain!)}>{x("Use my site", "استخدم موقعي")}</button>}
        {err && <span role="alert" className="text-sm text-[var(--danger)]">{err}</span>}
      </form>
      {res && !o && <p className="text-sm text-[var(--muted)]">{NOANS(x, res.status)}</p>}
      {res && o && (<>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card"><p className="text-xs text-[var(--muted)]">{x("Keywords it ranks for (top 100)", "كلمات يتصدر لها (أول 100)")}</p><p className="text-2xl font-semibold">{n(o.keywords, l)}</p></div>
          <div className="card" title={o.methodology}><p className="text-xs text-[var(--muted)]">{x("Estimated visits a month", "الزيارات الشهرية المقدّرة")} <span className="rounded border border-[var(--border)] px-1">{x("Estimate", "تقدير")}</span></p><p className="text-2xl font-semibold" data-testid="traffic-estimate">{n(o.trafficEstimate, l)}</p></div>
          <div className="card text-sm"><p className="text-xs text-[var(--muted)]">{x("Where it ranks", "أين يظهر")}</p><p>{x("Top 3", "أول 3")}: <b>{o.positions.top3}</b> · 4-10: <b>{o.positions.top10}</b> · 11-20: <b>{o.positions.top20}</b> · 21+: <b>{o.positions.rest}</b></p></div>
        </div>
        <p className="text-xs text-[var(--muted)]" data-testid="traffic-method">{o.methodology}</p>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="card"><h2 className="mb-2 font-medium">{x("Top pages", "أهم الصفحات")}</h2>
            <ul className="grid gap-1 text-sm">{o.topPages.slice(0, 10).map((p) => <li key={p.url} className="flex justify-between gap-2 border-b border-[var(--border)] py-1"><span className="min-w-0 break-all" dir="ltr">{p.url}</span><span className="shrink-0 text-[var(--muted)]">{p.keywords} · ~{n(p.estimatedTraffic, l)}</span></li>)}</ul></div>
          <div className="card"><h2 className="mb-2 font-medium">{x("Competitors", "المنافسون")}</h2>
            {res.competitors?.length ? <ul className="grid gap-1 text-sm">{res.competitors.slice(0, 10).map((c) => <li key={c.domain} className="flex justify-between gap-2 border-b border-[var(--border)] py-1"><span dir="ltr">{c.domain}</span><span className="text-[var(--muted)]">{x(`${c.sharedKeywords} shared keywords`, `${c.sharedKeywords} كلمة مشتركة`)}</span></li>)}</ul> : <p className="text-sm text-[var(--muted)]">{dash}</p>}</div>
        </div>
        <div className="card"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium">{x("Keywords it ranks for", "الكلمات التي يتصدر لها")}</h2>
          <button className="btn btn-ghost" type="button" onClick={() => downloadFile(`/api/projects/${project}/keyword-intel/domain`, org, `domain-${res.domain}.csv`, { method: "POST", body: { ...body, domain: res.domain, format: "csv" } }).then(csvFail(x))}>CSV</button></div>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-[var(--muted)]"><th className="text-start">{x("Keyword", "الكلمة")}</th><th>{x("Position", "الترتيب")}</th><th>{x("Searches/mo", "بحث/شهر")}</th><th>{x("How hard", "الصعوبة")}</th></tr></thead>
            <tbody>{(res.keywords ?? []).map((k) => <tr key={k.keyword} className="border-t border-[var(--border)]"><td>{k.keyword}</td><td>{k.position}</td><td>{n(k.volume, l)}</td><td>{n(k.kd, l)}</td></tr>)}</tbody></table></div></div>
      </>)}
    </div>
  );
}

// ---------------------------------------------------------------- K3 keyword gap
type GapRow = { keyword: string; volume: number | null; kd: number | null; you: number | null; rivals: Record<string, number | null>; view: string };
const VIEWS: [string, string, string, string][] = [["missing", "Missing", "ناقصة", "Rivals rank, you do not"], ["weak", "Weak", "ضعيفة", "You rank, but behind them"], ["strong", "Strong", "قوية", "You are ahead"], ["shared", "Shared", "مشتركة", "Everyone ranks about equally"]];
export function KeywordGap({ org, project, locale, info, lists }: { org: string; project: string; locale: string; info: Info; lists: ListRow[] }) {
  const x = bi(locale), l = locale;
  const [rivals, setRivals] = useState(info.rivals.join("\n")), [market, setMarket] = useState("AE"), [view, setView] = useState("missing"), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ status: string; rivals: string[]; failedRivals: string[]; counts: Record<string, number> | null; rows: GapRow[] | null } | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const rv = () => rivals.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  const body = () => ({ rivals: rv(), market, lang: l === "ar" ? "ar" : "en" });
  async function run() { setBusy(true); setErr(null); setSel(new Set()); const r = await post(`/api/projects/${project}/keyword-intel/gap`, org, body()); setBusy(false); if (r.ok) setRes(r.data); else setErr(r.error ?? ""); }
  const rows = (res?.rows ?? []).filter((r) => r.view === view);
  const picked: Picked[] = rows.filter((r) => sel.has(r.keyword)).map((r) => ({ keyword: r.keyword, volume: r.volume, kd: r.kd, intent: null, cpc: null }));
  return (
    <div className="grid gap-4" data-testid="keyword-gap">
      <Labels info={info} locale={l} />
      <form className="card grid gap-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <p className="text-sm">{x("You", "أنت")}: <b dir="ltr">{info.domain ?? dash}</b></p>
        <label className="grid gap-1 text-sm">{x("Rivals: up to 4 websites, one per line", "المنافسون: حتى 4 مواقع، كل موقع في سطر")}<textarea className="input" rows={4} value={rivals} onChange={(e) => setRivals(e.target.value)} placeholder="rival.com" data-testid="rivals" /></label>
        <div className="flex flex-wrap items-end gap-3"><MarketSelect info={info} value={market} set={setMarket} locale={l} />
          <button className="btn" disabled={busy || !rv().length || rv().length > 4}>{busy ? x("Comparing…", "جارٍ المقارنة…") : x("Compare keywords", "قارن الكلمات")}</button>
          {rv().length > 4 && <span className="text-sm text-[var(--danger)]">{x("At most 4 rivals.", "4 منافسين كحد أقصى.")}</span>}
          {err && <span role="alert" className="text-sm text-[var(--danger)]">{err}</span>}</div>
        <SavedSearches info={info} kind="gap" org={org} project={project} locale={l} label={rv().join(", ")} params={() => ({ rivals, market })} onLoad={(p) => { setRivals(p.rivals ?? ""); setMarket(p.market ?? "AE"); }} />
      </form>
      {res && !res.counts && <p className="text-sm text-[var(--muted)]">{NOANS(x, res.status)}</p>}
      {res?.counts && (
        <div className="card grid gap-3" data-testid="gap-results">
          {res.failedRivals.length > 0 && <p role="note" className="text-sm text-[var(--warn)]">{x("No data for: ", "لا بيانات لـ: ")}{res.failedRivals.join(", ")}</p>}
          <div className="flex flex-wrap gap-2" role="tablist">{VIEWS.map(([k, en, ar, hint]) => <button key={k} role="tab" aria-selected={view === k} title={hint} className={`btn ${view === k ? "" : "btn-ghost"}`} onClick={() => setView(k)}>{x(en, ar)} ({res.counts![k]})</button>)}</div>
          <p className="text-xs text-[var(--muted)]">{VIEWS.find((v) => v[0] === view)![3]}</p>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-[var(--muted)]"><th></th><th className="text-start">{x("Keyword", "الكلمة")}</th><th>{x("Searches/mo", "بحث/شهر")}</th><th>{x("How hard", "الصعوبة")}</th><th>{x("You", "أنت")}</th>{res.rivals.map((r) => <th key={r} dir="ltr">{r}</th>)}<th></th></tr></thead>
            <tbody>{rows.slice(0, 200).map((r) => <tr key={r.keyword} className="border-t border-[var(--border)]"><td><input type="checkbox" aria-label={r.keyword} checked={sel.has(r.keyword)} onChange={toggle(setSel, r.keyword)} /></td><td>{r.keyword}</td><td>{n(r.volume, l)}</td><td>{n(r.kd, l)}</td><td>{n(r.you, l)}</td>{res.rivals.map((v) => <td key={v}>{n(r.rivals[v], l)}</td>)}<td><BriefButton keyword={r.keyword} org={org} project={project} locale={l} /></td></tr>)}</tbody></table></div>
          {rows.length === 0 && <p className="text-sm text-[var(--muted)]">{x("Nothing in this view.", "لا شيء في هذا العرض.")}</p>}
          <div className="flex flex-wrap items-end justify-between gap-3"><SaveToList lists={lists} picked={picked} org={org} project={project} market={market} locale={l} />
            <button className="btn btn-ghost" type="button" onClick={() => downloadFile(`/api/projects/${project}/keyword-intel/gap`, org, "keyword-gap.csv", { method: "POST", body: { ...body(), format: "csv", view } }).then(csvFail(x))}>CSV</button></div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- saved lists
type Item = { keyword: string; volume: number | null; kd: number | null; intent: string | null; cpc: number | null; is_demo: boolean };
export function KeywordLists({ org, project, locale, lists, info, canWrite }: { org: string; project: string; locale: string; lists: ListRow[]; info: Info; canWrite: boolean }) {
  const x = bi(locale), l = locale, router = useRouter();
  const [name, setName] = useState(""), [market, setMarket] = useState("AE"), [open, setOpen] = useState<{ id: string; name: string; items: Item[] } | null>(null);
  async function create() { const r = await post(`/api/projects/${project}/keyword-lists`, org, { name, market }); if (r.ok) { setName(""); router.refresh(); } else toast(r.error ?? "", "error"); }
  async function show(id: string) { const r = await fetch(`/api/projects/${project}/keyword-lists/${id}`, { credentials: "include", headers: { "x-org-id": org }, cache: "no-store" }); if (r.ok) setOpen(await r.json()); }
  async function drop(id: string) { await del(`/api/projects/${project}/keyword-lists/${id}`, org); setOpen(null); router.refresh(); }
  async function removeKw(k: string) { await post(`/api/projects/${project}/keyword-lists/${open!.id}/remove`, org, { keywords: [k] }); await show(open!.id); router.refresh(); }
  return (
    <div className="grid gap-4" data-testid="keyword-lists">
      <Labels info={info} locale={l} />
      {canWrite && <form className="card flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label className="grid gap-1 text-sm">{x("New list", "قائمة جديدة")}<input className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={x("e.g. Dental services", "مثال: خدمات الأسنان")} /></label>
        <MarketSelect info={info} value={market} set={setMarket} locale={l} /><button className="btn" disabled={!name.trim()}>{x("Create", "أنشئ")}</button></form>}
      {lists.length === 0 ? <p className="text-sm text-[var(--muted)]" data-testid="lists-empty">{x("No lists yet. Find keywords in the explorer and add the ones you want to keep.", "لا توجد قوائم بعد. ابحث عن كلمات في المستكشف وأضف ما تريد الاحتفاظ به.")}</p> : (
        <ul className="grid gap-2">{lists.map((li) => <li key={li.id} className="card flex flex-wrap items-center justify-between gap-2"><span><b>{li.name}</b> <span className="text-sm text-[var(--muted)]">{li.market} · {x(`${li.items} keywords`, `${li.items} كلمة`)}</span></span>
          <span className="flex gap-2"><button className="btn btn-ghost" onClick={() => show(li.id)}>{x("Open", "افتح")}</button><button className="btn btn-ghost" onClick={() => downloadFile(`/api/projects/${project}/keyword-lists/${li.id}/export`, org, `${li.name}.csv`).then(csvFail(x))}>CSV</button>{canWrite && <button className="btn btn-ghost" onClick={() => drop(li.id)}>{x("Delete", "احذف")}</button>}</span></li>)}</ul>)}
      {open && <div className="card"><h2 className="mb-2 font-medium">{open.name}</h2>
        <table className="w-full text-sm"><thead><tr className="text-[var(--muted)]"><th className="text-start">{x("Keyword", "الكلمة")}</th><th>{x("Searches/mo", "بحث/شهر")}</th><th>{x("How hard", "الصعوبة")}</th><th>{x("Wants to", "الهدف")}</th><th></th></tr></thead>
          <tbody>{open.items.map((i) => <tr key={i.keyword} className="border-t border-[var(--border)]"><td>{i.keyword}{i.is_demo && <span className="ms-1 rounded border border-[var(--amber)] px-1 text-xs">{x("Sample data", "بيانات تجريبية")}</span>}</td><td>{n(i.volume, l)}</td><td>{n(i.kd, l)}</td><td>{intentLabel(i.intent, l)}</td><td>{canWrite && <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={() => removeKw(i.keyword)}>{x("Remove", "أزل")}</button>}</td></tr>)}</tbody></table>
        {open.items.length === 0 && <p className="text-sm text-[var(--muted)]">{x("This list is empty.", "هذه القائمة فارغة.")}</p>}</div>}
    </div>
  );
}
