"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { get, patch, post } from "@/lib/client";
import { toast } from "./toast";
import { MT } from "./metric-tip";

export type TrackerSet = { id: string; name: string; tags: string[]; engine: string; devices: string[]; country: string | null; city: string | null; depth: number; schedule: string; youtubeChannel: string | null };
export type TrackerRow = { setId: string; setName: string; tags: string[]; engine: string; device: string; country: string; city: string | null; keyword: string; status: string | null; observedAt: string | null; rank: number | null; url: string | null; lastOkRank?: number | null; lastOkAt: string | null; change: number | null; spark: (number | null)[] };
export type Tracker = {
  sets: TrackerSet[]; tags: string[]; rows: TrackerRow[]; engines: { id: string; enabled: boolean }[];
  distribution: { top3: number; p4_10: number; p11_20: number; p21_100: number; outside: number; total: number } | null;
  shareOfVoice: { methodology: string; own: string; rows: { domain: string; own: boolean; share: number; keywords: number }[] | null };
  features: { feature: string; present: number; ownIn: number; of: number }[] | null;
  urlChanges: { keyword: string; from: string; to: string; at: string }[];
};
export type Filters = { tag?: string; set?: string; device?: string; engine?: string };
const ENGINE_NAME: Record<string, { en: string; ar: string }> = { google: { en: "Google", ar: "جوجل" }, bing: { en: "Bing", ar: "بينج" }, yahoo: { en: "Yahoo", ar: "ياهو" }, yandex: { en: "Yandex", ar: "ياندكس" }, baidu: { en: "Baidu", ar: "بايدو" }, youtube: { en: "YouTube", ar: "يوتيوب" } };
const FEATURE_NAME: Record<string, { en: string; ar: string }> = { ai_overview: { en: "AI Overview", ar: "نظرة الذكاء الاصطناعي" }, people_also_ask: { en: "People also ask", ar: "أسئلة يطرحها الناس" }, featured_snippet: { en: "Featured snippet", ar: "المقتطف المميز" }, video: { en: "Video", ar: "فيديو" }, local_pack: { en: "Map pack", ar: "حزمة الخريطة" }, images: { en: "Images", ar: "صور" }, shopping: { en: "Shopping", ar: "تسوق" } };
const COUNTRIES = ["AE", "SA", "QA", "KW", "BH", "OM", "EG", "US", "GB"];
const dash = "—";
const day = (s: string | null) => (s ? s.slice(0, 10) : dash);

export function rankText(r: Pick<TrackerRow, "status" | "rank" | "lastOkRank" | "lastOkAt">, x: ReturnType<typeof bi>, depth?: number): string {
  if (r.status === null) return x("Not checked yet", "لم يُفحص بعد");
  if (r.status !== "ok") return `${x("Check failed", "فشل الفحص")}${r.lastOkAt ? ` · ${r.lastOkRank == null ? dash : `#${r.lastOkRank}`} (${day(r.lastOkAt)})` : ""}`;
  return r.rank === null ? x(`Outside the top ${depth ?? 10}`, `خارج أول ${depth ?? 10}`) : `#${r.rank}`;
}

/** Rank history chart: position 1 at the top. Missing checks leave a gap; "outside the results" is a hollow dot on the bottom line; failed checks are grey ticks, never a position. */
export function RankChart({ series, depth, locale }: { series: { at: string; status: string; rank: number | null }[]; depth: number; locale: string }) {
  const x = bi(locale);
  if (!series.length) return <p className="text-sm text-[var(--muted)]">{x("No checks yet.", "لا توجد فحوص بعد.")}</p>;
  const W = 560, H = 160, P = 28, max = depth;
  const px = (i: number) => P + (series.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (series.length - 1));
  const py = (r: number) => P + ((Math.min(r, max) - 1) / Math.max(1, max - 1)) * (H - 2 * P);
  const segs: string[] = []; let cur = "";
  series.forEach((s, i) => { if (s.status === "ok" && s.rank !== null) cur += `${cur ? "L" : "M"}${px(i)},${py(s.rank)}`; else if (cur) { segs.push(cur); cur = ""; } });
  if (cur) segs.push(cur);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-xl" role="img" aria-label={x("Position history, 1 is the top", "تاريخ الترتيب، 1 هو الأعلى")} data-testid="rank-chart">
      <line x1={P} x2={W - P} y1={H - P} y2={H - P} stroke="var(--border)" /><text x={4} y={P + 4} fontSize="10" fill="var(--muted)">1</text><text x={4} y={H - P + 4} fontSize="10" fill="var(--muted)">{max}</text>
      {segs.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--accent, #2563eb)" strokeWidth="2" />)}
      {series.map((s, i) => s.status !== "ok" ? <line key={i} x1={px(i)} x2={px(i)} y1={H - P - 4} y2={H - P + 4} stroke="var(--muted)" strokeWidth="2"><title>{x("Check failed", "فشل الفحص")} {day(s.at)}</title></line>
        : s.rank === null ? <circle key={i} cx={px(i)} cy={H - P} r="3.5" fill="none" stroke="var(--muted)"><title>{x(`Outside the top ${max}`, `خارج أول ${max}`)} {day(s.at)}</title></circle>
        : <circle key={i} cx={px(i)} cy={py(s.rank)} r="3" fill="var(--accent, #2563eb)"><title>#{s.rank} {day(s.at)}</title></circle>)}
      <text x={P} y={H - 4} fontSize="10" fill="var(--muted)">{day(series[0]!.at)}</text><text x={W - P} y={H - 4} fontSize="10" textAnchor="end" fill="var(--muted)">{day(series[series.length - 1]!.at)}</text>
    </svg>
  );
}

function History({ org, project, row, depth, locale }: { org: string; project: string; row: TrackerRow; depth: number; locale: string }) {
  const x = bi(locale);
  const [series, setSeries] = useState<{ at: string; status: string; rank: number | null }[] | null>(null);
  async function load() { const r = await get(`/api/projects/${project}/rank-tracker/history?set=${row.setId}&keyword=${encodeURIComponent(row.keyword)}&device=${row.device}`, org); setSeries(r?.series ?? []); }
  return series ? <div className="py-2"><RankChart series={series} depth={depth} locale={locale} /></div> : <button type="button" className="underline" onClick={load}>{x("History", "السجل")}</button>;
}

const BUCKETS: ["top3" | "p4_10" | "p11_20" | "p21_100" | "outside", string, string][] = [["top3", "1-3", "1-3"], ["p4_10", "4-10", "4-10"], ["p11_20", "11-20", "11-20"], ["p21_100", "21-100", "21-100"]];

export function RankTracker({ org, project, locale, data, canWrite, filters }: { org: string; project: string; locale: string; data: Tracker; canWrite: boolean; filters: Filters }) {
  const x = bi(locale), router = useRouter();
  const [busy, setBusy] = useState(false);
  const depthOf = (id: string) => data.sets.find((s) => s.id === id)?.depth ?? 10;
  const eng = (id: string) => ENGINE_NAME[id]?.[locale === "ar" ? "ar" : "en"] ?? id;
  async function run(setId?: string) {
    setBusy(true);
    const r = await post(`/api/projects/${project}/rank-check`, org, setId ? { setId } : {});
    setBusy(false);
    if (r.ok) { toast(x("Check queued. Results appear here when it finishes.", "تمت جدولة الفحص. ستظهر النتائج هنا عند انتهائه."), "ok"); router.refresh(); }
    else toast(r.data?.message === "dataforseo_not_configured" ? x("Rank checks need a DataForSEO key. Ask the admin to add it.", "فحص الترتيب يحتاج مفتاح DataForSEO. اطلب من المسؤول إضافته.") : r.data?.code === "engine_disabled" ? x("This search engine is not switched on yet.", "محرك البحث هذا غير مفعّل بعد.") : `${x("Could not start the check.", "تعذر بدء الفحص.")} ${r.error ?? ""}`, "error");
  }
  async function save(set: TrackerSet, e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const devices = ["desktop", "mobile"].filter((d) => f.get(`d-${d}`) === "on");
    const r = await patch(`/api/projects/${project}/keyword-sets/${set.id}`, org, { schedule: f.get("schedule"), tags: String(f.get("tags") ?? "").split(",").map((s) => s.trim()).filter(Boolean), devices: devices.length ? devices : ["desktop"] });
    if (r.ok) { toast(x("Saved.", "تم الحفظ."), "ok"); router.refresh(); } else toast(r.error ?? x("Could not save.", "تعذر الحفظ."), "error");
  }
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), lang = String(f.get("lang"));
    const keywords = String(f.get("keywords")).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((text) => ({ text, lang }));
    const devices = ["desktop", "mobile"].filter((d) => f.get(`d-${d}`) === "on");
    const city = String(f.get("city") ?? "").trim();
    const r = await post(`/api/projects/${project}/keyword-sets`, org, {
      name: f.get("name"), keywords, devices: devices.length ? devices : ["desktop"], engine: f.get("engine"), schedule: f.get("schedule"), depth: Number(f.get("depth")),
      tags: String(f.get("tags") ?? "").split(",").map((s) => s.trim()).filter(Boolean), ...(f.get("country") ? { country: f.get("country") } : {}), ...(city ? { city } : {}), ...(f.get("channel") ? { youtubeChannel: String(f.get("channel")) } : {}),
    });
    if (r.ok) { toast(x("List added.", "تمت إضافة القائمة."), "ok"); (e.target as HTMLFormElement).reset(); router.refresh(); } else toast(r.data?.code === "engine_disabled" ? x("This search engine is not switched on yet.", "محرك البحث هذا غير مفعّل بعد.") : (r.error ?? x("Could not add the list.", "تعذرت إضافة القائمة.")), "error");
  }
  const total = data.rows.length;
  return (
    <div className="grid gap-4" data-testid="rank-tracker">
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]"><span className="rounded border border-[var(--border)] px-2 py-0.5">{x("Observed", "مرصود")}</span><span>{x("Positions come from stored search result checks. A dash or \"not checked\" is never position 0.", "المراكز من فحوص محفوظة لنتائج البحث. الشرطة أو «لم يُفحص» ليست المركز 0.")}</span></p>

      <form method="get" className="card flex flex-wrap items-end gap-3 text-sm" data-testid="rank-filters">
        <label className="grid gap-1">{x("Tag", "الوسم")}<select name="tag" defaultValue={filters.tag ?? ""} className="input"><option value="">{x("All", "الكل")}</option>{data.tags.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label className="grid gap-1">{x("Search engine", "محرك البحث")}<select name="engine" defaultValue={filters.engine ?? ""} className="input"><option value="">{x("All", "الكل")}</option>{data.engines.map((e) => <option key={e.id} value={e.id}>{eng(e.id)}</option>)}</select></label>
        <label className="grid gap-1">{x("Device", "الجهاز")}<select name="device" defaultValue={filters.device ?? ""} className="input"><option value="">{x("All", "الكل")}</option><option value="desktop">{x("Computer", "حاسوب")}</option><option value="mobile">{x("Phone", "هاتف")}</option></select></label>
        <button className="btn btn-ghost">{x("Filter", "تصفية")}</button>
        {canWrite && <button type="button" className="btn ms-auto" disabled={busy || data.sets.length === 0} onClick={() => run()} data-testid="run-all">{x("Check rankings now", "افحص الترتيب الآن")}</button>}
      </form>

      {data.distribution ? (
        <div className="card" data-testid="distribution">
          <h2 className="mb-2 font-medium">{x("Where your keywords rank", "أين تترتب كلماتك")}</h2>
          <ul className="grid gap-1 text-sm">{BUCKETS.map(([k, label]) => <li key={k} className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2"><span>{label}</span><span className="h-3 rounded bg-[var(--border)]"><span className="block h-3 rounded bg-[var(--accent,#2563eb)]" style={{ width: `${data.distribution!.total ? (data.distribution![k] / data.distribution!.total) * 100 : 0}%` }} /></span><span className="text-end">{data.distribution![k]}</span></li>)}
            <li className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2 text-[var(--muted)]"><span>{x("Outside", "خارج")}</span><span className="h-3 rounded bg-[var(--border)]"><span className="block h-3 rounded bg-[var(--muted)]" style={{ width: `${(data.distribution.outside / data.distribution.total) * 100}%` }} /></span><span className="text-end">{data.distribution.outside}</span></li></ul>
          <p className="mt-1 text-xs text-[var(--muted)]">{x(`${data.distribution.total} keyword checks that succeeded; failed or missing checks are left out.`, `${data.distribution.total} فحصًا ناجحًا؛ الفحوص الفاشلة أو الناقصة مستبعدة.`)}</p>
        </div>
      ) : null}

      <div className="card overflow-x-auto p-0" data-testid="rank-table">
        {total === 0 ? <p className="p-4 text-sm text-[var(--muted)]" data-testid="rank-empty">{x("No keywords yet. Add a list below, then check rankings.", "لا توجد كلمات بعد. أضف قائمة أدناه ثم افحص الترتيب.")}</p> : (
          <table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{x("Keyword", "الكلمة")}</th><th className="p-3 text-start">{x("Where", "أين")}</th><th className="p-3 text-start">{x("Position", "المركز")}<MT k="rank_position" l={locale} /></th><th className="p-3 text-start">{x("Change", "التغيّر")}<MT k="rank_change" l={locale} /></th><th className="p-3 text-start">{x("Your page", "صفحتك")}</th><th className="p-3 text-start">{x("Last check", "آخر فحص")}<MT k="last_check" l={locale} /></th><th className="p-3" /></tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={`${r.setId}|${r.device}|${r.keyword}`} className="border-b border-[var(--border)] align-top last:border-0">
                <td className="p-3">{r.keyword}<div className="text-xs text-[var(--muted)]">{r.setName}{r.tags.length ? ` · ${r.tags.join(", ")}` : ""}</div></td>
                <td className="p-3 text-xs">{eng(r.engine)} · {r.device === "mobile" ? x("Phone", "هاتف") : x("Computer", "حاسوب")} · {r.country}{r.city ? ` · ${r.city}` : ""}</td>
                <td className="p-3">{rankText(r, x, depthOf(r.setId))}</td>
                <td className="p-3">{r.change === null || r.change === 0 ? dash : r.change > 0 ? <span className="text-emerald-700">▲ {r.change}</span> : <span className="text-red-700">▼ {-r.change}</span>}</td>
                <td className="break-all p-3 text-xs" dir="ltr">{r.url ?? dash}</td>
                <td className="p-3 text-xs">{day(r.observedAt)}</td>
                <td className="p-3"><History org={org} project={project} row={r} depth={depthOf(r.setId)} locale={locale} /></td>
              </tr>))}</tbody>
          </table>)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card" data-testid="share-of-voice">
          <h2 className="mb-1 font-medium">{x("Share of voice vs competitors", "حصة الظهور مقابل المنافسين")} <span className="rounded border border-[var(--border)] px-1.5 text-xs font-normal">{x("Estimate", "تقدير")}</span></h2>
          {data.shareOfVoice.rows ? <ul className="grid gap-1 text-sm">{data.shareOfVoice.rows.map((s) => <li key={s.domain} className="flex justify-between gap-2 border-b border-[var(--border)] py-1" dir="ltr"><span className={s.own ? "font-medium" : ""}>{s.domain}{s.own ? ` (${x("you", "أنت")})` : ""}</span><span>{(s.share * 100).toFixed(0)}% · {s.keywords}</span></li>)}</ul>
            : <p className="text-sm text-[var(--muted)]">{x("Add competitors in Competitor watch and run a check to see this.", "أضف منافسين في مراقبة المنافسين ثم افحص لترى هذا.")}</p>}
          <p className="mt-1 text-xs text-[var(--muted)]">{data.shareOfVoice.methodology}</p>
        </div>
        <div className="card" data-testid="serp-features">
          <h2 className="mb-1 font-medium">{x("Search result features: do you appear in them?", "ميزات نتائج البحث: هل تظهر فيها؟")}</h2>
          {data.features && data.features.length ? <ul className="grid gap-1 text-sm">{data.features.map((f) => <li key={f.feature} className="flex justify-between gap-2 border-b border-[var(--border)] py-1"><span>{FEATURE_NAME[f.feature]?.[locale === "ar" ? "ar" : "en"] ?? f.feature}</span><span>{x(`you in ${f.ownIn} of ${f.present}`, `أنت في ${f.ownIn} من ${f.present}`)}</span></li>)}</ul>
            : <p className="text-sm text-[var(--muted)]">{x("No features seen in the stored results yet.", "لم تُرصد ميزات في النتائج المحفوظة بعد.")}</p>}
        </div>
      </div>

      <div className="card" data-testid="url-changes">
        <h2 className="mb-1 font-medium">{x("Your ranking page changed", "تغيّرت صفحتك المصنّفة")}</h2>
        {data.urlChanges.length ? <ul className="grid gap-1 text-sm">{data.urlChanges.slice(0, 15).map((c, i) => <li key={i} className="border-b border-[var(--border)] py-1" dir="ltr"><b>{c.keyword}</b> <span className="text-[var(--muted)]">{day(c.at)}</span><div className="break-all text-xs">{c.from} → {c.to}</div></li>)}</ul>
          : <p className="text-sm text-[var(--muted)]">{x("No change in which of your pages ranks. You are also emailed when it happens.", "لا تغيّر في أي صفحة لك تتصدر. ستصلك رسالة أيضًا عند حدوثه.")}</p>}
      </div>

      {canWrite && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={create} className="card grid gap-3 text-sm" data-testid="add-list">
            <h2 className="font-medium">{x("Add a keyword list", "أضف قائمة كلمات")}</h2>
            <label className="grid gap-1">{x("Name", "الاسم")}<input name="name" required maxLength={120} className="input" /></label>
            <label className="grid gap-1">{x("Keywords (one per line)", "الكلمات (واحدة في كل سطر)")}<textarea name="keywords" required rows={4} className="input" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">{x("Language", "اللغة")}<select name="lang" className="input"><option value="en">English</option><option value="ar">العربية</option></select></label>
              <label className="grid gap-1">{x("Search engine", "محرك البحث")}<select name="engine" className="input">{data.engines.map((e) => <option key={e.id} value={e.id} disabled={!e.enabled}>{eng(e.id)}{e.enabled ? "" : ` (${x("off", "متوقف")})`}</option>)}</select></label>
              <label className="grid gap-1">{x("Country", "الدولة")}<select name="country" className="input"><option value="">{x("Project country", "دولة المشروع")}</option>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="grid gap-1">{x("City (optional)", "المدينة (اختياري)")}<input name="city" maxLength={80} className="input" placeholder="Dubai" /></label>
              <label className="grid gap-1">{x("How often", "كم مرة")}<select name="schedule" defaultValue="daily" className="input"><option value="daily">{x("Every day", "كل يوم")}</option><option value="weekly">{x("Every week", "كل أسبوع")}</option><option value="off">{x("Only when I click", "عند الضغط فقط")}</option></select></label>
              <label className="grid gap-1">{x("How deep", "العمق")}<select name="depth" defaultValue="10" className="input">{[10, 20, 50, 100].map((d) => <option key={d} value={d}>{x(`Top ${d}`, `أول ${d}`)}</option>)}</select></label>
            </div>
            <label className="grid gap-1">{x("Tags (comma separated)", "الوسوم (مفصولة بفواصل)")}<input name="tags" className="input" /></label>
            <label className="grid gap-1">{x("YouTube channel name (YouTube lists only)", "اسم قناة يوتيوب (لقوائم يوتيوب فقط)")}<input name="channel" maxLength={120} className="input" /></label>
            <fieldset className="flex gap-4"><label><input type="checkbox" name="d-desktop" defaultChecked /> {x("Computer", "حاسوب")}</label><label><input type="checkbox" name="d-mobile" /> {x("Phone", "هاتف")}</label></fieldset>
            <button className="btn w-fit">{x("Add list", "أضف القائمة")}</button>
          </form>
          <div className="card grid content-start gap-3 text-sm" data-testid="set-settings">
            <h2 className="font-medium">{x("Your lists", "قوائمك")}</h2>
            {data.sets.length === 0 ? <p className="text-[var(--muted)]">{dash}</p> : data.sets.map((s) => (
              <form key={s.id} onSubmit={(e) => save(s, e)} className="grid gap-2 border-b border-[var(--border)] pb-3 last:border-0">
                <div className="flex flex-wrap items-center justify-between gap-2"><b>{s.name}</b><span className="text-xs text-[var(--muted)]">{eng(s.engine)} · {s.country ?? x("project country", "دولة المشروع")}{s.city ? ` · ${s.city}` : ""} · {x(`top ${s.depth}`, `أول ${s.depth}`)}</span></div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid gap-1">{x("How often", "كم مرة")}<select name="schedule" defaultValue={s.schedule} className="input"><option value="daily">{x("Every day", "كل يوم")}</option><option value="weekly">{x("Every week", "كل أسبوع")}</option><option value="off">{x("Only when I click", "عند الضغط فقط")}</option></select></label>
                  <label className="grid gap-1">{x("Tags", "الوسوم")}<input name="tags" defaultValue={s.tags.join(", ")} className="input" /></label>
                  <label><input type="checkbox" name="d-desktop" defaultChecked={s.devices.includes("desktop")} /> {x("Computer", "حاسوب")}</label>
                  <label><input type="checkbox" name="d-mobile" defaultChecked={s.devices.includes("mobile")} /> {x("Phone", "هاتف")}</label>
                  <button className="btn btn-ghost">{x("Save", "حفظ")}</button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(s.id)}>{x("Check this list", "افحص هذه القائمة")}</button>
                </div>
              </form>))}
          </div>
        </div>
      )}
    </div>
  );
}
