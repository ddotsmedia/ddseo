"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { bi } from "@/lib/bi";
import { del, patch, post } from "@/lib/client";
import { toast } from "./toast";
import { lp } from "@/lib/paths";

type Endpoint = { id: string; kind: string; name: string; host: string; events: string[]; active: boolean; lastStatus: string | null; lastAt: string | null; failures: number };
type Key = { id: string; name: string; prefix: string; last_used_at: string | null; revoked_at: string | null; created_at: string };
type Sheet = { id: string; project: string; project_id: string; dataset: string; spreadsheet_id: string; sheet_name: string; cadence: string; last_run_at: string | null; last_status: string | null; last_rows: number | null };
export type IntegrationsData = { endpoints: Endpoint[]; keys: Key[]; sheets: Sheet[]; projects: { id: string; name: string }[]; canManage: boolean; project: string | null; base: string };
const EVENTS = ["finding.created", "crawl.completed", "rank.changed", "monitor.alert"] as const;
const DATASETS = ["findings", "ranks", "actions", "ai_metrics"] as const;

/** Slack / Teams / Google Chat alert hooks, outgoing webhooks, API keys, Looker Studio CSV and the scheduled Google Sheets export. */
export function IntegrationsManager({ org, locale, data }: { org: string; locale: string; data: IntegrationsData }) {
  const x = bi(locale), router = useRouter();
  const [kind, setKind] = useState("slack"), [name, setName] = useState(""), [url, setUrl] = useState(""), [evs, setEvs] = useState<string[]>([...EVENTS]), [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null), [keyName, setKeyName] = useState(""), [newKey, setNewKey] = useState<string | null>(null);
  const [sheet, setSheet] = useState({ projectId: data.project ?? data.projects[0]?.id ?? "", dataset: "findings", spreadsheet: "", sheetName: "DDSEO", cadence: "weekly" });
  const done = (r: { ok: boolean; error?: string }, ok: string) => { if (r.ok) { toast(ok); router.refresh(); } else toast(r.error ?? x("Something went wrong.", "حدث خطأ."), "error"); };
  const evLabel: Record<string, string> = { "finding.created": x("New issue found", "مشكلة جديدة"), "crawl.completed": x("Crawl finished", "اكتمل الزحف"), "rank.changed": x("Ranking changed", "تغيّر الترتيب"), "monitor.alert": x("Site monitor alert", "تنبيه مراقبة الموقع") };
  const kindLabel: Record<string, string> = { webhook: x("Webhook", "ويبهوك"), slack: "Slack", teams: "Microsoft Teams", gchat: "Google Chat" };
  async function addHook(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); const r = await post("/api/integrations/endpoints", org, { kind, name, url, events: evs }); setBusy(false);
    if (r.ok) { setName(""); setUrl(""); setSecret(r.data.secret ?? null); toast(x("Added", "تمت الإضافة")); router.refresh(); } else toast(r.error ?? "", "error");
  }
  async function addKey(e: React.FormEvent) { e.preventDefault(); setBusy(true); const r = await post("/api/integrations/keys", org, { name: keyName }); setBusy(false); if (r.ok) { setKeyName(""); setNewKey(r.data.key); router.refresh(); } else toast(r.error ?? "", "error"); }
  const hint = kind === "slack" ? "https://hooks.slack.com/services/…" : kind === "teams" ? "https://….webhook.office.com/…" : kind === "gchat" ? "https://chat.googleapis.com/v1/spaces/…" : "https://hooks.zapier.com/…";
  return (
    <div className="grid gap-6" data-testid="integrations">
      <section className="card grid gap-3" data-testid="hooks">
        <h2 className="font-medium">{x("Alert hooks and webhooks", "تنبيهات الدردشة والويبهوك")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Send DDSEO alerts to Slack, Microsoft Teams or Google Chat, or call your own address (Zapier, Make, your server) when something happens. Addresses are stored encrypted and only public https addresses are accepted.", "أرسل تنبيهات DDSEO إلى Slack أو Microsoft Teams أو Google Chat، أو استدعِ عنوانك (Zapier أو Make أو خادمك) عند حدوث أمر ما. تُخزَّن العناوين مشفّرة ولا تُقبل إلا عناوين https العامة.")}</p>
        {data.endpoints.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("No hooks yet.", "لا توجد ويبهوكات بعد.")}</p> : (
          <ul className="grid gap-2">{data.endpoints.map((h) => (
            <li key={h.id} className="rounded border border-[var(--border)] p-3 text-sm" data-testid="hook-row">
              <div className="flex flex-wrap items-center justify-between gap-2"><span><b>{h.name}</b> · {kindLabel[h.kind] ?? h.kind} · <span dir="ltr" className="text-[var(--muted)]">{h.host}</span></span><span className={h.active ? "chip chip-pass" : "chip chip-fail"}>{h.active ? x("On", "يعمل") : x("Off", "متوقف")}</span></div>
              <p className="mt-1 text-xs text-[var(--muted)]">{h.events.map((e) => evLabel[e] ?? e).join(", ")} · {h.lastStatus ? `${h.lastStatus}${h.lastAt ? ` (${new Date(h.lastAt).toLocaleString(locale)})` : ""}` : x("not used yet", "لم يُستخدم بعد")}{h.failures ? ` · ${h.failures} ${x("failures", "إخفاقات")}` : ""}</p>
              {data.canManage && <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost" onClick={async () => { const r = await post(`/api/integrations/endpoints/${h.id}/test`, org); if (r.ok && r.data.ok) toast(x("Test sent: it arrived.", "أُرسل الاختبار ووصل.")); else toast(x(`Test failed: ${r.data?.error ?? r.error ?? ""}`, `فشل الاختبار: ${r.data?.error ?? r.error ?? ""}`), "error"); router.refresh(); }}>{x("Send a test", "أرسل اختبارًا")}</button>
                <button type="button" className="btn btn-ghost" onClick={async () => done(await patch(`/api/integrations/endpoints/${h.id}`, org, { active: !h.active }), h.active ? x("Turned off", "تم الإيقاف") : x("Turned on", "تم التشغيل"))}>{h.active ? x("Turn off", "إيقاف") : x("Turn on", "تشغيل")}</button>
                <button type="button" className="btn btn-ghost" onClick={async () => { if (window.confirm(x("Delete this hook?", "حذف هذا الويبهوك؟"))) done(await del(`/api/integrations/endpoints/${h.id}`, org), x("Deleted", "تم الحذف")); }}>{x("Delete", "حذف")}</button>
              </div>}
            </li>))}</ul>)}
        {secret && <div className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] p-3 text-sm" role="status" data-testid="hook-secret">{x("Signing secret (shown once). Use it to verify the X-DDSEO-Signature header, an HMAC-SHA256 of timestamp.body:", "سر التوقيع (يظهر مرة واحدة). استخدمه للتحقق من ترويسة X-DDSEO-Signature، وهي HMAC-SHA256 للنص timestamp.body:")}<br /><code dir="ltr" className="break-all">{secret}</code></div>}
        {data.canManage ? (
          <form onSubmit={addHook} className="grid gap-2 border-t border-[var(--border)] pt-3" data-testid="hook-form">
            <div className="grid gap-2 sm:grid-cols-[auto_1fr]"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={x("Type", "النوع")}>{Object.entries(kindLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input className="input min-w-0" value={name} onChange={(e) => setName(e.target.value)} placeholder={x("Name (optional)", "الاسم (اختياري)")} maxLength={80} /></div>
            <input dir="ltr" type="url" required className="input min-w-0" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={hint} aria-label={x("Address", "العنوان")} />
            <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="mb-1 text-xs text-[var(--muted)]">{x("Send when", "أرسل عند")}</legend>{EVENTS.map((e) => <label key={e} className="flex items-center gap-1"><input type="checkbox" className="h-4 w-4" checked={evs.includes(e)} onChange={(ev) => setEvs((p) => (ev.target.checked ? [...p, e] : p.filter((z) => z !== e)))} />{evLabel[e]}</label>)}</fieldset>
            <button className="btn w-fit" disabled={busy || !url || evs.length === 0}>{x("Add hook", "أضف ويبهوك")}</button>
          </form>) : <p className="text-xs text-[var(--muted)]">{x("Only an owner or admin can add hooks.", "يستطيع المالك أو المدير فقط إضافة ويبهوكات.")}</p>}
      </section>

      <section className="card grid gap-3" data-testid="api-keys">
        <h2 className="font-medium">{x("API keys", "مفاتيح API")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Read-only access to your projects, issues, ranks and AI metrics. A key is shown once and only a hash is kept. Limits per hour: 100 on the free plan, 1,000 with a licence.", "وصول للقراءة فقط إلى مشاريعك ومشكلاتك وترتيبك ومقاييس الذكاء الاصطناعي. يظهر المفتاح مرة واحدة ويُحفظ ملخّصه المشفّر فقط. الحد في الساعة: 100 للخطة المجانية و1000 مع الترخيص.")} <Link className="underline" href={`${lp(locale)}/api-docs`}>{x("API documentation", "توثيق API")}</Link></p>
        {newKey && <div className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] p-3 text-sm" role="status" data-testid="new-key">{x("Copy your key now. It will not be shown again:", "انسخ مفتاحك الآن. لن يظهر مرة أخرى:")}<br /><code dir="ltr" className="break-all">{newKey}</code> <button type="button" className="btn btn-ghost ms-2" onClick={() => { navigator.clipboard?.writeText(newKey); toast(x("Copied", "تم النسخ")); }}>{x("Copy", "نسخ")}</button></div>}
        {data.keys.length === 0 ? <p className="text-sm text-[var(--muted)]">{x("No keys yet.", "لا توجد مفاتيح بعد.")}</p> : <ul className="grid gap-1 text-sm">{data.keys.map((k) => <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-1.5"><span><b>{k.name}</b> · <code dir="ltr">{k.prefix}…</code> · <span className="text-[var(--muted)]">{k.revoked_at ? x("revoked", "ملغى") : k.last_used_at ? x(`last used ${new Date(k.last_used_at).toLocaleDateString(locale)}`, `آخر استخدام ${new Date(k.last_used_at).toLocaleDateString(locale)}`) : x("never used", "لم يُستخدم")}</span></span>{!k.revoked_at && data.canManage && <button type="button" className="btn btn-ghost" onClick={async () => { if (window.confirm(x("Revoke this key? Anything using it stops working.", "إلغاء هذا المفتاح؟ سيتوقف كل ما يستخدمه."))) done(await del(`/api/integrations/keys/${k.id}`, org), x("Revoked", "تم الإلغاء")); }}>{x("Revoke", "إلغاء")}</button>}</li>)}</ul>}
        {data.canManage && <form onSubmit={addKey} className="flex flex-wrap gap-2"><input className="input min-w-0 flex-1" value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder={x("Key name, for example Looker Studio", "اسم المفتاح، مثل Looker Studio")} maxLength={80} aria-label={x("Key name", "اسم المفتاح")} /><button className="btn" disabled={busy}>{x("Create key", "أنشئ مفتاحًا")}</button></form>}
      </section>

      <section className="card grid gap-3" data-testid="looker">
        <h2 className="font-medium">{x("Looker Studio and spreadsheets", "Looker Studio وجداول البيانات")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Every dataset is available as a CSV address. In Looker Studio add a data source with a file or CSV URL; in Google Sheets use IMPORTDATA. Use a dedicated key, because the address contains it.", "كل مجموعة بيانات متاحة كعنوان CSV. في Looker Studio أضف مصدر بيانات من ملف أو رابط CSV؛ وفي Google Sheets استخدم IMPORTDATA. استخدم مفتاحًا مخصصًا لأن العنوان يحتويه.")}</p>
        {data.project ? <ul className="grid gap-1 text-xs" dir="ltr">{DATASETS.map((d) => <li key={d}><code className="break-all">{data.base}/api/v1/projects/{data.project}/export/{d}.csv?key=YOUR_KEY</code></li>)}</ul> : <p className="text-sm text-[var(--muted)]">{x("Create a project first.", "أنشئ مشروعًا أولًا.")}</p>}
      </section>

      <section className="card grid gap-3" data-testid="sheets">
        <h2 className="font-medium">{x("Scheduled export to Google Sheets", "تصدير مجدول إلى Google Sheets")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Writes a dataset into a Google Sheet daily or weekly. It needs the Google connection with Sheets access, which is not switched on for this installation yet: runs are recorded as \"waiting for Google\" and the same data stays available as CSV above.", "يكتب مجموعة بيانات في Google Sheet يوميًا أو أسبوعيًا. يحتاج اتصال Google مع صلاحية Sheets وهو غير مفعّل بعد في هذا التثبيت: تُسجَّل التشغيلات كـ«بانتظار Google» وتبقى البيانات نفسها متاحة كـ CSV أعلاه.")}</p>
        {data.sheets.length > 0 && <ul className="grid gap-1 text-sm">{data.sheets.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-1.5"><span>{s.project} · {s.dataset} · {s.cadence === "daily" ? x("daily", "يوميًا") : x("weekly", "أسبوعيًا")} · <span className="text-[var(--muted)]">{s.last_status === "no_provider" ? x("waiting for Google", "بانتظار Google") : s.last_status ?? x("not run yet", "لم يعمل بعد")}{s.last_rows !== null ? ` (${s.last_rows})` : ""}</span></span>{data.canManage && <span className="flex gap-1"><button type="button" className="btn btn-ghost" onClick={async () => done(await post(`/api/integrations/sheets/${s.id}/run`, org), x("Run recorded", "سُجّل التشغيل"))}>{x("Run now", "شغّل الآن")}</button><button type="button" className="btn btn-ghost" onClick={async () => done(await del(`/api/integrations/sheets/${s.id}`, org), x("Deleted", "تم الحذف"))}>{x("Delete", "حذف")}</button></span>}</li>)}</ul>}
        {data.canManage && data.projects.length > 0 && (
          <form onSubmit={async (e) => { e.preventDefault(); done(await post("/api/integrations/sheets", org, sheet), x("Export scheduled", "تمت جدولة التصدير")); }} className="grid gap-2 sm:grid-cols-2">
            <select className="input" value={sheet.projectId} onChange={(e) => setSheet({ ...sheet, projectId: e.target.value })} aria-label={x("Project", "المشروع")}>{data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select className="input" value={sheet.dataset} onChange={(e) => setSheet({ ...sheet, dataset: e.target.value })} aria-label={x("Dataset", "البيانات")}>{DATASETS.map((d) => <option key={d} value={d}>{d}</option>)}</select>
            <input dir="ltr" className="input sm:col-span-2" required value={sheet.spreadsheet} onChange={(e) => setSheet({ ...sheet, spreadsheet: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…" aria-label={x("Google Sheet address", "عنوان Google Sheet")} />
            <input className="input" value={sheet.sheetName} onChange={(e) => setSheet({ ...sheet, sheetName: e.target.value })} aria-label={x("Tab name", "اسم التبويب")} />
            <select className="input" value={sheet.cadence} onChange={(e) => setSheet({ ...sheet, cadence: e.target.value })} aria-label={x("How often", "التكرار")}><option value="weekly">{x("Weekly", "أسبوعيًا")}</option><option value="daily">{x("Daily", "يوميًا")}</option></select>
            <button className="btn w-fit">{x("Schedule", "جدولة")}</button>
          </form>)}
      </section>

      <section className="card grid gap-2" data-testid="extension-card">
        <h2 className="font-medium">{x("Browser extension", "إضافة المتصفح")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("A Chrome extension checks the page you are looking at (meta tags, headings, structured data, AI-crawler rules in robots.txt, hreflang) in one click and opens the free DDSEO check for the site. It stores nothing and sends nothing until you press Open in DDSEO. Load it from the integrations/chrome-extension folder in developer mode until it is published in the Chrome Web Store.", "إضافة كروم تفحص الصفحة التي تتصفحها (الوسوم والعناوين والبيانات المنظمة وقواعد زواحف الذكاء الاصطناعي في robots.txt وhreflang) بنقرة واحدة، وتفتح فحص DDSEO المجاني للموقع. لا تخزّن ولا ترسل شيئًا حتى تضغط «افتح في DDSEO». حمّلها من مجلد integrations/chrome-extension في وضع المطوّر إلى أن تُنشر في متجر كروم.")}</p>
      </section>
    </div>
  );
}
