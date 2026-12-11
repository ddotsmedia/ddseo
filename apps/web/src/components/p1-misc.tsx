"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { bi } from "@/lib/bi";
import { del, get, patch, post, put } from "@/lib/client";
import { HELP_FOR } from "@/lib/guide-content";
import { toast } from "./toast";
import { PushToggle } from "./p2-misc";
import { lp, stripDash } from "@/lib/paths";

/** Opens the branded, print-ready report (fetched with the session and workspace header, then handed to the browser). */
export function WhiteLabelButton({ org, project, locale, label }: { org: string; project: string; locale: string; label: string }) {
  const x = bi(locale);
  return <button type="button" className="btn btn-ghost" onClick={async () => {
    const res = await fetch(`/api/projects/${project}/white-label-report?lang=${locale}`, { credentials: "include", headers: { "x-org-id": org } });
    if (!res.ok) { toast(x("Could not open the report.", "تعذر فتح التقرير."), "error"); return; }
    const url = URL.createObjectURL(await res.blob());
    const w = window.open(url, "_blank");
    if (!w) toast(x("Allow pop-ups to open the report.", "اسمح بالنوافذ المنبثقة لفتح التقرير."), "error"); else setTimeout(() => w.print(), 700);
  }}>{label}</button>;
}

/** "?" in the top bar: opens the guide at the section for the page you are on. */
export function HelpLink({ locale, label }: { locale: string; label: string }) {
  const path = stripDash(usePathname() ?? "/");
  const hit = Object.keys(HELP_FOR).sort((a, b) => b.length - a.length).find((k) => path === k || path.startsWith(`${k}/`));
  return <Link href={`${lp(locale)}/dashboard/guide#${hit ? HELP_FOR[hit] : "start"}`} className="btn btn-ghost" aria-label={label} data-testid="help-link">?</Link>;
}

/** Workspace switcher: only shown when the person belongs to more than one workspace (agency clients, shared workspaces). */
export function OrgSwitcher({ orgs, current, label, locale }: { orgs: { id: string; name: string }[]; current?: string; label: string; locale: string }) {
  if (orgs.length < 2) return null;
  return (
    <select aria-label={label} data-testid="org-switcher" className="input max-w-[12rem]" value={current ?? ""} onChange={(e) => { document.cookie = `ddseo_ctx=${e.target.value}:; path=/; max-age=31536000; samesite=lax`; window.location.href = `${lp(locale)}/dashboard`; }}>
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}

/** Instant alerts and optional WhatsApp, per person. The weekly digest switch sits next to it (PrefsForm). */
export function AlertsForm({ locale }: { locale: string }) {
  const x = bi(locale);
  const [s, setS] = useState<{ instantCritical: boolean; instantDrops: boolean; whatsappNumber: string; whatsappOn: boolean; whatsappAvailable: boolean } | null>(null);
  const [num, setNum] = useState("");
  useEffect(() => { get("/api/account/alerts").then((r) => { if (r) { setS(r); setNum(r.whatsappNumber ?? ""); } }); }, []);
  async function save(p: Record<string, unknown>) {
    const res = await fetch("/api/account/alerts", { method: "PUT", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { setS(d); toast(x("Saved", "تم الحفظ")); } else toast(Array.isArray(d.message) ? d.message.join(" ") : d.message ?? x("Could not save", "تعذر الحفظ"), "error");
  }
  if (!s) return null;
  return (
    <section className="card mt-6 max-w-xl" data-testid="alerts-form">
      <h2 className="font-medium">{x("Alerts", "التنبيهات")}</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{x("The weekly email lists wins, drops, new critical issues and AI mention changes. Instant alerts tell you the same day.", "يعرض البريد الأسبوعي الإنجازات والتراجعات والمشكلات الحرجة الجديدة وتغيّر ذكر علامتك في الذكاء الاصطناعي. التنبيهات الفورية تخبرك في اليوم نفسه.")}</p>
      <label className="mt-3 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={s.instantCritical} onChange={(e) => save({ instantCritical: e.target.checked })} /><span>{x("Instant alert for a new critical issue", "تنبيه فوري عند ظهور مشكلة حرجة جديدة")}</span></label>
      <label className="mt-2 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={s.instantDrops} onChange={(e) => save({ instantDrops: e.target.checked })} /><span>{x("Instant alert for a big ranking drop or fewer AI answers naming you", "تنبيه فوري عند تراجع كبير في الترتيب أو قلة إجابات الذكاء التي تذكرك")}</span></label>
      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <h3 className="text-sm font-medium">WhatsApp</h3>
        <div className="mt-2 flex flex-wrap gap-2"><input dir="ltr" value={num} onChange={(e) => setNum(e.target.value)} placeholder="+971501234567" aria-label="WhatsApp number" className="input min-w-0 flex-1" /><button type="button" className="btn btn-ghost" onClick={() => save({ whatsappNumber: num })}>{x("Save number", "حفظ الرقم")}</button></div>
        <label className="mt-2 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={s.whatsappOn} disabled={!s.whatsappNumber} onChange={(e) => save({ whatsappOn: e.target.checked })} /><span>{x("Send the instant alerts to WhatsApp too", "أرسل التنبيهات الفورية إلى واتساب أيضًا")}</span></label>
        {!s.whatsappAvailable && <p className="mt-1 text-xs text-[var(--muted)]">{x("WhatsApp delivery is not switched on for this installation yet; your choice is saved and takes effect when it is.", "إرسال واتساب غير مفعّل بعد في هذا التثبيت؛ اختيارك محفوظ وسيعمل عند التفعيل.")}</p>}
      </div>
      <PushToggle locale={locale} />
    </section>
  );
}

/** Brand voice: rules + example text, and a box to check any text against them. Flags only. */
export function BrandVoiceForm({ org, project, locale, initial }: { org: string; project: string; locale: string; initial: { avoid: string[]; use: string[]; tone: string; maxSentenceWords: number | null; allowExclamation: boolean; example: string } }) {
  const x = bi(locale);
  const [v, setV] = useState({ avoid: initial.avoid.join(", "), use: initial.use.join(", "), tone: initial.tone, max: initial.maxSentenceWords ? String(initial.maxSentenceWords) : "", excl: initial.allowExclamation, example: initial.example });
  const [text, setText] = useState(""), [flags, setFlags] = useState<{ kind: string; message: string }[] | null>(null), [configured, setConfigured] = useState(true);
  const list = (s: string) => s.split(/[,\n،]/).map((t) => t.trim()).filter(Boolean);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await put(`/api/projects/${project}/brand-voice`, org, { avoid: list(v.avoid), use: list(v.use), tone: v.tone, maxSentenceWords: v.max ? Number(v.max) : null, allowExclamation: v.excl, example: v.example });
    if (r.ok) toast(x("Voice rules saved", "تم حفظ قواعد الصوت")); else toast(r.error ?? "", "error");
  }
  async function check() { const r = await post(`/api/projects/${project}/brand-voice/check`, org, { text, lang: locale }); if (r.ok) { setFlags(r.data.flags); setConfigured(r.data.configured); } else toast(r.error ?? "", "error"); }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={save} className="card grid gap-3" data-testid="voice-form">
        <h2 className="font-medium">{x("Your voice", "صوت علامتك")}</h2>
        <label className="grid gap-1 text-sm">{x("Words and phrases to avoid (comma separated)", "كلمات وعبارات يجب تجنبها (مفصولة بفواصل)")}<input className="input" value={v.avoid} onChange={(e) => setV({ ...v, avoid: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">{x("Terms you prefer to use", "مصطلحات تفضّل استخدامها")}<input className="input" value={v.use} onChange={(e) => setV({ ...v, use: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">{x("Tone", "النبرة")}<select className="input" value={v.tone} onChange={(e) => setV({ ...v, tone: e.target.value })}><option value="neutral">{x("Neutral", "محايدة")}</option><option value="formal">{x("Formal", "رسمية")}</option><option value="friendly">{x("Friendly", "ودية")}</option></select></label>
        <label className="grid gap-1 text-sm">{x("Longest sentence (words, optional)", "أطول جملة (كلمات، اختياري)")}<input type="number" min={5} max={80} className="input" value={v.max} onChange={(e) => setV({ ...v, max: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.excl} onChange={(e) => setV({ ...v, excl: e.target.checked })} />{x("Exclamation marks are fine", "علامات التعجب مقبولة")}</label>
        <label className="grid gap-1 text-sm">{x("Example of text that sounds like you", "مثال لنص يشبه صوتك")}<textarea rows={5} className="input" value={v.example} onChange={(e) => setV({ ...v, example: e.target.value })} /></label>
        <button className="btn w-fit">{x("Save voice rules", "حفظ قواعد الصوت")}</button>
      </form>
      <section className="card grid content-start gap-3" data-testid="voice-check">
        <h2 className="font-medium">{x("Check a text", "افحص نصًا")}</h2>
        <p className="text-sm text-[var(--muted)]">{x("Paste a draft or a title. DDSEO only flags what differs from your rules; it never rewrites. AI drafts and title options are checked the same way.", "الصق مسودة أو عنوانًا. يشير DDSEO فقط إلى ما يخالف قواعدك ولا يعيد الكتابة. مسودات الذكاء الاصطناعي وخيارات العناوين تُفحص بالطريقة نفسها.")}</p>
        <textarea rows={6} className="input" value={text} onChange={(e) => setText(e.target.value)} aria-label={x("Text to check", "النص المراد فحصه")} />
        <button type="button" className="btn w-fit" disabled={!text.trim()} onClick={check}>{x("Check", "افحص")}</button>
        {flags && (!configured ? <p className="text-sm">{x("Save your voice rules first.", "احفظ قواعد الصوت أولًا.")}</p> : flags.length === 0 ? <p role="status" className="text-sm">{x("No differences from your voice rules.", "لا اختلافات عن قواعد صوتك.")}</p> : <ul role="status" className="grid gap-1 text-sm">{flags.map((f, i) => <li key={i} className="flex gap-2"><span aria-hidden>⚑</span>{f.message}</li>)}</ul>)}
      </section>
    </div>
  );
}

type Plan = { id: string; topic: string; keeperUrl: string; members: { url: string; reason: string; clicks: number | null }[]; outline: string[]; redirects: { from: string; to: string }[]; status: string };
/** Merge planner approval queue. Approving records the decision and unlocks the 301 map; nothing is changed on the site. */
export function MergePlanner({ org, project, locale, plans, canWrite }: { org: string; project: string; locale: string; plans: Plan[]; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [busy, setBusy] = useState(false);
  const reason = (r: string) => (r === "thin" ? x("thin page", "صفحة ضعيفة") : r === "duplicate" ? x("near-duplicate", "شبه مكررة") : x("competes for the same searches", "تنافس على نفس عمليات البحث"));
  async function suggest() { setBusy(true); const r = await post(`/api/projects/${project}/merge-plans/suggest?lang=${locale}`, org); setBusy(false); if (r.ok) { toast(r.data.proposed ? x(`${r.data.proposed} merge plan(s) found`, `تم العثور على ${r.data.proposed} خطة دمج`) : x("No pages to merge right now.", "لا صفحات للدمج حاليًا.")); router.refresh(); } else toast(r.error ?? "", "error"); }
  async function decide(id: string, status: string) { const r = await patch(`/api/projects/${project}/merge-plans/${id}`, org, { status }); if (r.ok) { toast(x("Saved", "تم الحفظ")); router.refresh(); } else toast(r.error ?? "", "error"); }
  async function csv(id: string) { const res = await fetch(`/api/projects/${project}/merge-plans/${id}/redirects.csv`, { credentials: "include", headers: { "x-org-id": org } }); if (!res.ok) { toast(x("Approve the plan first.", "اعتمد الخطة أولًا."), "error"); return; } const url = URL.createObjectURL(await res.blob()); const a = document.createElement("a"); a.href = url; a.download = "ddseo-301-map.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
  return (
    <div className="grid gap-4">
      {canWrite && <button type="button" className="btn w-fit" disabled={busy} onClick={suggest}>{x("Find pages to merge", "ابحث عن صفحات للدمج")}</button>}
      {plans.length === 0 && <p className="card text-sm text-[var(--muted)]" data-testid="merge-empty">{x("No merge plans yet. Connect Search Console and run a crawl, then press Find pages to merge.", "لا خطط دمج بعد. اربط Search Console وشغّل فحصًا ثم اضغط ابحث عن صفحات للدمج.")}</p>}
      {plans.map((p) => (
        <article key={p.id} className="card" data-testid="merge-plan">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{p.topic}</h2><span className={`chip ${p.status === "approved" ? "chip-pass" : "chip-neutral"}`}>{p.status === "proposed" ? x("Waiting for you", "بانتظار قرارك") : p.status === "approved" ? x("Approved", "معتمدة") : x("Dismissed", "مرفوضة")}</span></div>
          <p className="mt-2 text-sm"><b>{x("Keep", "أبقِ")}:</b> <span dir="ltr" className="break-all">{p.keeperUrl}</span></p>
          <p className="mt-1 text-sm"><b>{x("Merge into it", "ادمج فيها")}:</b></p>
          <ul className="grid gap-0.5 text-sm">{p.members.map((m) => <li key={m.url} className="break-all"><span dir="ltr">{m.url}</span> <span className="text-[var(--muted)]">({reason(m.reason)})</span></li>)}</ul>
          <details className="mt-2 text-sm"><summary className="cursor-pointer">{x("Merge outline", "مخطط الدمج")}</summary><ol className="mt-1 list-decimal ps-5">{p.outline.map((o) => <li key={o}>{o}</li>)}</ol></details>
          <details className="mt-1 text-sm"><summary className="cursor-pointer">{x("301 map (for a person to apply)", "خريطة 301 (لتطبّقها بنفسك)")}</summary><ul className="mt-1 grid gap-0.5" dir="ltr">{p.redirects.map((r) => <li key={r.from} className="break-all">{r.from} → {r.to}</li>)}</ul></details>
          <div className="mt-3 flex flex-wrap gap-2">
            {canWrite && p.status === "proposed" && <><button type="button" className="btn" onClick={() => decide(p.id, "approved")}>{x("Approve plan", "اعتماد الخطة")}</button><button type="button" className="btn btn-ghost" onClick={() => decide(p.id, "dismissed")}>{x("Dismiss", "رفض")}</button></>}
            {p.status === "approved" && <button type="button" className="btn btn-ghost" onClick={() => csv(p.id)}>{x("Download 301 map (CSV)", "تنزيل خريطة 301 (CSV)")}</button>}
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">{x("DDSEO never redirects or edits pages by itself. Approving only records your decision and unlocks the redirect list for your developer.", "لا يقوم DDSEO بإعادة التوجيه أو تعديل الصفحات بنفسه. الاعتماد يسجّل قرارك فقط ويفتح قائمة التحويلات لمطوّرك.")}</p>
        </article>))}
    </div>
  );
}
