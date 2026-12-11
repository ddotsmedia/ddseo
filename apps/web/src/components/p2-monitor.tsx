"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { post, put } from "@/lib/client";
import { toast } from "./toast";

type Ev = { id: string; url: string; kind: string; severity: string; text: { en: string; ar: string }; created_at: string };
type Up = { checks: number; upPct: number | null; avgMs: number | null; lastDownAt: string | null };
export type MonitorData = {
  enabled: boolean; uptimeOn: boolean; extraPages: string[]; pageCap: number; host: string; schedulers: boolean;
  pages: { url: string; status: number | null; title: string | null; fetched: boolean }[];
  sslExpiresAt: string | null; domainExpiresAt: string | null; lastDailyAt: string | null; lastUptimeAt: string | null;
  uptime: { d7: Up; d30: Up }; events: Ev[];
};
const SEV: Record<string, string> = { critical: "chip chip-fail", high: "chip chip-needs", medium: "chip chip-neutral", low: "chip chip-neutral" };

/** Site change monitor: daily light check of key pages, certificate and domain expiry, 5-minute uptime ping. Own site only. */
export function MonitorPanel({ org, project, locale, data }: { org: string; project: string; locale: string; data: MonitorData }) {
  const x = bi(locale), router = useRouter();
  const [extra, setExtra] = useState(data.extraPages.join("\n")), [busy, setBusy] = useState(false);
  const days = (iso: string | null) => (iso ? Math.floor((Date.parse(iso) - Date.now()) / 86_400_000) : null);
  async function save(p: Record<string, unknown>) {
    setBusy(true); const r = await put(`/api/projects/${project}/monitor`, org, p); setBusy(false);
    if (r.ok) { toast(x("Saved", "تم الحفظ")); router.refresh(); } else toast(r.error ?? "", "error");
  }
  async function check(mode: "daily" | "uptime") {
    setBusy(true); const r = await post(`/api/projects/${project}/monitor/check`, org, { mode }); setBusy(false);
    if (r.ok) { toast(mode === "daily" ? x(`Checked ${r.data.pages} page(s): ${r.data.events} change(s) found.`, `تم فحص ${r.data.pages} صفحة: ${r.data.events} تغيير.`) : r.data.ok ? x("The site answered.", "الموقع يستجيب.") : x("The site did not answer.", "الموقع لا يستجيب.")); router.refresh(); } else toast(r.error ?? "", "error");
  }
  const ssl = days(data.sslExpiresAt), dom = days(data.domainExpiresAt);
  const u7 = data.uptime.d7, u30 = data.uptime.d30;
  return (
    <div className="grid gap-4" data-testid="monitor-panel">
      <section className="card grid gap-3">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={data.enabled} disabled={busy} onChange={(e) => save({ enabled: e.target.checked })} data-testid="monitor-enabled" /><span><b>{x("Watch my site for changes", "راقب موقعي بحثًا عن التغييرات")}</b><br /><span className="text-[var(--muted)]">{x(`Once a day DDSEO looks at up to ${data.pageCap} key pages of ${data.host} (the home page, pages you pin and the pages closest to it) and tells you if the title, description, robots tag, canonical, status code or structured data changed, or if a page got noindex. It also watches the certificate and domain expiry.`, `مرة يوميًا يفحص DDSEO حتى ${data.pageCap} صفحات رئيسية من ${data.host} (الصفحة الرئيسية والصفحات التي تثبّتها والأقرب إليها) ويخبرك إذا تغيّر العنوان أو الوصف أو وسم الروبوتات أو canonical أو رمز الحالة أو البيانات المنظمة، أو أُضيف noindex. كما يراقب انتهاء الشهادة والنطاق.`)}</span></span></label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={data.uptimeOn} disabled={busy || !data.enabled} onChange={(e) => save({ uptimeOn: e.target.checked })} /><span><b>{x("Uptime ping every 5 minutes", "فحص التوفّر كل 5 دقائق")}</b><br /><span className="text-[var(--muted)]">{x("One light request to your home page. Two failed checks in a row count as down and you get an alert.", "طلب خفيف واحد للصفحة الرئيسية. يُعدّ فشل فحصين متتاليين توقفًا ويصلك تنبيه.")}</span></span></label>
        {!data.schedulers && <p className="text-xs text-[var(--muted)]" role="note">{x("Background checks are paused on this installation (light mode). Use Check now.", "الفحوص الخلفية متوقفة في هذا التثبيت (الوضع الخفيف). استخدم «افحص الآن».")}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={busy || !data.enabled} onClick={() => check("daily")}>{x("Check key pages now", "افحص الصفحات الرئيسية الآن")}</button>
          <button type="button" className="btn btn-ghost" disabled={busy || !data.enabled} onClick={() => check("uptime")}>{x("Ping now", "افحص التوفّر الآن")}</button>
        </div>
        <p className="text-xs text-[var(--muted)]">{x("Last daily check", "آخر فحص يومي")}: {data.lastDailyAt ? new Date(data.lastDailyAt).toLocaleString(locale) : "—"} · {x("Last ping", "آخر فحص توفّر")}: {data.lastUptimeAt ? new Date(data.lastUptimeAt).toLocaleString(locale) : "—"}</p>
      </section>

      <section className="card grid gap-2">
        <h2 className="font-medium">{x("Pages to watch", "الصفحات المراقَبة")}</h2>
        <p className="text-sm text-[var(--muted)]">{x(`Add up to 5 pages of ${data.host} to always include (one address per line). Only your own site can be watched.`, `أضف حتى 5 صفحات من ${data.host} لتُفحص دائمًا (عنوان في كل سطر). يمكن مراقبة موقعك فقط.`)}</p>
        <textarea dir="ltr" className="input min-h-20" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={`https://${data.host}/pricing`} aria-label={x("Pinned pages", "الصفحات المثبتة")} />
        <button type="button" className="btn btn-ghost w-fit" disabled={busy} onClick={() => save({ extraPages: extra.split("\n").map((s) => s.trim()).filter(Boolean) })}>{x("Save pages", "احفظ الصفحات")}</button>
        {data.pages.length > 0 && <ul className="grid gap-1 text-sm">{data.pages.map((p) => <li key={p.url} className="flex flex-wrap justify-between gap-2 border-b border-[var(--border)] py-1"><span dir="ltr" className="min-w-0 break-all">{p.url}</span><span className="text-[var(--muted)]">{p.fetched ? p.status ?? "?" : x("no answer", "لا استجابة")}{p.title ? ` · ${p.title}` : ""}</span></li>)}</ul>}
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="card"><h3 className="text-sm text-[var(--muted)]">{x("Uptime, last 7 days", "التوفّر، آخر 7 أيام")}</h3><p className="mt-1 text-2xl font-semibold" data-testid="uptime-7">{u7.upPct === null ? "—" : `${u7.upPct}%`}</p><p className="text-xs text-[var(--muted)]">{u7.checks ? x(`${u7.checks} checks${u7.avgMs ? ` · ${u7.avgMs} ms average` : ""}`, `${u7.checks} فحصًا${u7.avgMs ? ` · متوسط ${u7.avgMs} مللي ثانية` : ""}`) : x("No checks yet", "لا توجد فحوص بعد")}</p></div>
        <div className="card"><h3 className="text-sm text-[var(--muted)]">{x("Uptime, last 30 days", "التوفّر، آخر 30 يومًا")}</h3><p className="mt-1 text-2xl font-semibold">{u30.upPct === null ? "—" : `${u30.upPct}%`}</p><p className="text-xs text-[var(--muted)]">{u30.lastDownAt ? x(`Last down ${new Date(u30.lastDownAt).toLocaleString(locale)}`, `آخر توقف ${new Date(u30.lastDownAt).toLocaleString(locale)}`) : x("No outage recorded", "لم يُسجَّل توقف")}</p></div>
        <div className="card"><h3 className="text-sm text-[var(--muted)]">{x("Certificate and domain", "الشهادة والنطاق")}</h3><p className="mt-1 text-sm">{ssl === null ? x("Certificate: not checked yet", "الشهادة: لم تُفحص بعد") : x(`Certificate: ${ssl} days left`, `الشهادة: متبقي ${ssl} يومًا`)}</p><p className="text-sm">{dom === null ? x("Domain: expiry unknown", "النطاق: تاريخ الانتهاء غير معروف") : x(`Domain: ${dom} days left`, `النطاق: متبقي ${dom} يومًا`)}</p></div>
      </section>

      <section className="card grid gap-2" data-testid="monitor-events">
        <h2 className="font-medium">{x("Changes and alerts", "التغييرات والتنبيهات")}</h2>
        {data.events.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("Nothing has changed since the monitor was turned on.", "لم يتغير شيء منذ تفعيل المراقبة.")}</p> : (
          <ul className="grid gap-1 text-sm">{data.events.map((e) => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-1.5"><span className="min-w-0 break-words"><span className={SEV[e.severity] ?? "chip chip-neutral"}>{e.severity}</span> {e.text[locale === "ar" ? "ar" : "en"]}</span><span className="text-xs text-[var(--muted)]">{new Date(e.created_at).toLocaleString(locale)}</span></li>)}</ul>)}
      </section>
    </div>
  );
}
