"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { bi } from "@/lib/bi";
import { get, post } from "@/lib/client";
import { toast } from "./toast";

/** Fetches a file with the session + workspace header and hands it to the browser as a download. */
export async function downloadFile(path: string, org: string, filename: string, init?: { method?: string; body?: unknown }): Promise<boolean> {
  const res = await fetch(path, { method: init?.method ?? "GET", credentials: "include", headers: { "x-org-id": org, ...(init?.body ? { "content-type": "application/json" } : {}) }, body: init?.body ? JSON.stringify(init.body) : undefined });
  if (!res.ok) return false;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export function csvOf(rows: string[][]): string {
  const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/**
 * "CSV on every table": adds a Download CSV button above each data table on the page (header row + body rows as displayed, formulas neutralised).
 * Tables inside the admin panel have their own export; tables marked data-no-csv are skipped.
 */
export function TableCsv({ locale }: { locale: string }) {
  const x = bi(locale), path = usePathname();
  useEffect(() => {
    const done: HTMLElement[] = [];
    // Wait until the page has finished hydrating: inserting a node next to a table that React has not hydrated yet causes hydration error #418.
    const timer = setTimeout(() => document.querySelectorAll<HTMLTableElement>("main table, [data-app-content] table").forEach((t, i) => {
      if (t.dataset.noCsv !== undefined || t.dataset.csvReady || t.rows.length < 2) return;
      t.dataset.csvReady = "1";
      const wrap = document.createElement("div"); wrap.className = "flex justify-end px-1 py-1"; wrap.dataset.testid = "table-csv";
      const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-ghost"; b.style.minHeight = "32px"; b.textContent = x("Download CSV", "تنزيل CSV");
      b.onclick = () => {
        const rows = [...t.rows].map((r) => [...r.cells].map((c) => (c.innerText ?? c.textContent ?? "").replace(/\s+/g, " ").trim()));
        const url = URL.createObjectURL(new Blob([csvOf(rows)], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a"); a.href = url; a.download = `${(path ?? "table").replace(/^\/(en|ar)\/?/, "").replace(/\W+/g, "-") || "table"}-${i + 1}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      };
      wrap.appendChild(b); t.parentElement?.insertBefore(wrap, t); done.push(wrap);
    }), 1200);
    return () => { clearTimeout(timer); for (const w of done) w.remove(); document.querySelectorAll<HTMLTableElement>("table[data-csv-ready]").forEach((t) => delete t.dataset.csvReady); };
  }, [path, x]);
  return null;
}

/** Registers the service worker (offline page + push) and offers "Install app" when the browser says it can. */
export function PwaRegister() {
  useEffect(() => { if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {}); }, []);
  return null;
}
type InstallEvent = Event & { prompt: () => Promise<void> };
export function InstallButton({ locale }: { locale: string }) {
  const x = bi(locale), [ev, setEv] = useState<InstallEvent | null>(null);
  useEffect(() => { const h = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); }; window.addEventListener("beforeinstallprompt", h); return () => window.removeEventListener("beforeinstallprompt", h); }, []);
  if (!ev) return null;
  return <button type="button" className="btn btn-ghost" data-testid="pwa-install" onClick={async () => { await ev.prompt(); setEv(null); }}>{x("Install the app", "ثبّت التطبيق")}</button>;
}

const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
/** Push notifications switch (Settings > Alerts). Needs a signed-in browser that supports push and server VAPID keys; otherwise it says why. */
export function PushToggle({ locale }: { locale: string }) {
  const x = bi(locale);
  const [cfg, setCfg] = useState<{ configured: boolean; publicKey: string | null; devices: number; enabled: boolean } | null>(null), [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  useEffect(() => { get("/api/push/config").then(setCfg); }, []);
  if (!cfg) return null;
  async function on() {
    setBusy(true);
    try {
      if (!cfg!.publicKey) { toast(x("Push needs server keys that are not set up yet.", "الإشعارات تحتاج مفاتيح خادم لم تُضبط بعد."), "error"); return; }
      if ((await Notification.requestPermission()) !== "granted") { toast(x("Notifications are blocked in this browser.", "الإشعارات محظورة في هذا المتصفح."), "error"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cfg!.publicKey) as BufferSource });
      const j = sub.toJSON();
      const r = await post("/api/push/subscribe", "", { endpoint: j.endpoint, keys: j.keys, locale });
      if (r.ok) { toast(x("Notifications are on for this device.", "الإشعارات مفعّلة على هذا الجهاز.")); setCfg({ ...cfg!, devices: cfg!.devices + 1 }); } else toast(r.error ?? "", "error");
    } finally { setBusy(false); }
  }
  async function off() {
    setBusy(true);
    try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { await post("/api/push/unsubscribe", "", { endpoint: sub.endpoint }); await sub.unsubscribe(); } setCfg({ ...cfg!, devices: Math.max(0, cfg!.devices - 1) }); toast(x("Notifications are off for this device.", "تم إيقاف الإشعارات على هذا الجهاز.")); } finally { setBusy(false); }
  }
  async function pref(v: boolean) { const r = await fetch("/api/account/alerts", { method: "PUT", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ pushOn: v }) }); if (r.ok) setCfg({ ...cfg!, enabled: v }); }
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-3" data-testid="push-toggle">
      <h3 className="text-sm font-medium">{x("Phone and browser notifications", "إشعارات الهاتف والمتصفح")}</h3>
      <p className="mt-1 text-xs text-[var(--muted)]">{x("Install DDSEO as an app, then turn this on to get the instant alerts as notifications.", "ثبّت DDSEO كتطبيق ثم فعّل هذا لتصلك التنبيهات الفورية كإشعارات.")}</p>
      {!supported ? <p className="mt-2 text-xs text-[var(--muted)]">{x("This browser does not support notifications.", "هذا المتصفح لا يدعم الإشعارات.")}</p> : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={on}>{x("Turn on for this device", "تفعيل على هذا الجهاز")}</button>
          {cfg.devices > 0 && <button type="button" className="btn btn-ghost" disabled={busy} onClick={off}>{x("Turn off for this device", "إيقاف على هذا الجهاز")}</button>}
          <span className="text-xs text-[var(--muted)]">{x(`${cfg.devices} device(s)`, `${cfg.devices} جهاز`)}</span>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={cfg.enabled} onChange={(e) => pref(e.target.checked)} />{x("Send alerts as notifications", "أرسل التنبيهات كإشعارات")}</label>
        </div>)}
      {!cfg.configured && <p className="mt-2 text-xs text-[var(--muted)]">{x("Delivery is not switched on for this installation yet (it needs push keys); your choice is saved and takes effect when it is.", "الإرسال غير مفعّل بعد في هذا التثبيت (يحتاج مفاتيح إشعارات)؛ يُحفظ اختيارك ويعمل عند التفعيل.")}</p>}
    </div>
  );
}

type SeriesRes = { days: number; series: { date: string; clicks: number | null }[]; updates: { id: string; starts_on: string; name: string; kind: string; url: string | null }[] };
/** Search clicks per day with Google core/spam update dates as markers. Days without data are gaps, never zeros. */
export function UpdateTimeline({ org, project, locale, days = 90 }: { org: string; project: string; locale: string; days?: number }) {
  const x = bi(locale), [d, setD] = useState<SeriesRes | null>(null), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { get(`/api/projects/${project}/search-series?days=${days}`, org).then(setD); }, [org, project, days]);
  if (!d) return null;
  const pts = d.series.filter((s) => s.clicks !== null), W = 640, H = 140, P = 8;
  const t0 = Date.now() - d.days * 86_400_000, tx = (iso: string) => P + ((Date.parse(iso) - t0) / (d.days * 86_400_000)) * (W - 2 * P);
  const max = Math.max(1, ...pts.map((p) => p.clicks!)), ty = (v: number) => H - P - (v / max) * (H - 2 * P - 14);
  const ups = d.updates.filter((u) => Date.parse(u.starts_on) >= t0);
  const kindLabel: Record<string, string> = { core: x("core", "أساسي"), spam: x("spam", "سبام"), helpful_content: x("helpful content", "المحتوى المفيد"), reviews: x("reviews", "المراجعات"), other: x("other", "أخرى") };
  return (
    <section className="card grid gap-2" data-testid="update-timeline" ref={ref}>
      <h2 className="font-medium">{x("Search clicks and Google updates", "نقرات البحث وتحديثات جوجل")}</h2>
      {pts.length < 2 ? <p className="text-sm text-[var(--muted)]">{x("Connect Search Console to see daily clicks here. Update dates are listed below.", "اربط Search Console لترى النقرات اليومية هنا. تواريخ التحديثات مدرجة أدناه.")}</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={x("Daily search clicks with Google update dates", "النقرات اليومية مع تواريخ تحديثات جوجل")} style={{ direction: "ltr" }}>
          <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={pts.map((p) => `${tx(p.date).toFixed(1)},${ty(p.clicks!).toFixed(1)}`).join(" ")} />
          {ups.map((u) => <g key={u.id}><line x1={tx(u.starts_on)} x2={tx(u.starts_on)} y1={14} y2={H - P} stroke={u.kind === "spam" ? "var(--danger)" : "var(--accent)"} strokeDasharray="4 3" /><text x={tx(u.starts_on) + 3} y={11} fontSize="9" fill="currentColor">{u.starts_on.slice(5)}</text></g>)}
        </svg>)}
      {ups.length ? <ul className="grid gap-1 text-sm">{ups.map((u) => <li key={u.id}><span className="tabular-nums">{u.starts_on}</span> · {u.url ? <a className="underline" href={u.url} rel="noreferrer" target="_blank">{u.name}</a> : u.name} <span className="chip chip-neutral">{kindLabel[u.kind] ?? u.kind}</span></li>)}</ul> : <p className="text-sm text-[var(--muted)]">{x("No Google update dates in this period.", "لا توجد تواريخ تحديثات لجوجل في هذه الفترة.")}</p>}
      <p className="text-xs text-[var(--muted)]">{x("A curated list that DDSEO keeps up to date by hand; check the Google Search Status Dashboard for the latest. A drop near a marker may be related, but it does not prove the cause.", "قائمة منتقاة يحدّثها DDSEO يدويًا؛ راجع لوحة حالة بحث جوجل لأحدث المعلومات. قد يرتبط التراجع القريب من علامة بها لكنه لا يثبت السبب.")}</p>
    </section>
  );
}

type Claim = { id: string; status: string; rewardDays: number | null; claimedAt: string };
export type ReferralData = { code: string | null; link: string | null; days: number; max: number; rewarded: number; creditDays: number; claims: Claim[]; referredBy: boolean; canManage: boolean };
/** Referral: share the code or link; enter a code if you were invited. */
export function ReferralPanel({ org, locale, data }: { org: string; locale: string; data: ReferralData }) {
  const x = bi(locale), [code, setCode] = useState(""), [busy, setBusy] = useState(false);
  async function claim(e: React.FormEvent) { e.preventDefault(); setBusy(true); const r = await post("/api/referral/claim", org, { code }); setBusy(false); if (r.ok) { toast(r.data?.note ?? x("Saved", "تم الحفظ")); location.reload(); } else toast(r.error ?? "", "error"); }
  const st: Record<string, string> = { pending: x("Waiting for their licence key", "بانتظار مفتاح ترخيصهم"), rewarded: x("Rewarded", "تمت المكافأة"), skipped: x("Not rewarded", "بدون مكافأة") };
  return (
    <div className="grid max-w-2xl gap-4" data-testid="referral">
      <section className="card grid gap-2">
        <h2 className="font-medium">{x("Invite a company, earn 30 days", "ادعُ شركة واحصل على 30 يومًا")}</h2>
        <p className="text-sm text-[var(--muted)]">{x(`When a company you invited redeems a licence key, your licence gets ${data.days} extra days. Up to ${data.max} rewards. The company must be different from yours.`, `عندما تستخدم شركة دعوتها مفتاح ترخيص، يُضاف إلى ترخيصك ${data.days} يومًا. حتى ${data.max} مكافأة. يجب أن تكون الشركة مختلفة عن شركتك.`)}</p>
        {data.code ? (
          <>
            <div className="flex flex-wrap items-center gap-2"><code dir="ltr" className="rounded bg-[var(--accent-tint)] px-3 py-2 text-lg font-semibold tracking-widest" data-testid="referral-code">{data.code}</code><button type="button" className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(data.link ?? data.code!); toast(x("Link copied", "تم نسخ الرابط")); }}>{x("Copy invite link", "انسخ رابط الدعوة")}</button></div>
            <p dir="ltr" className="break-all text-xs text-[var(--muted)]">{data.link}</p>
          </>) : <p className="text-sm text-[var(--muted)]">{x("Only an owner or admin can see the invite code.", "يستطيع المالك أو المدير فقط رؤية رمز الدعوة.")}</p>}
        <p className="text-sm">{x(`Earned so far: ${data.rewarded} of ${data.max}.`, `ما تم كسبه: ${data.rewarded} من ${data.max}.`)}{data.creditDays > 0 ? ` ${x(`${data.creditDays} days will be added when you redeem your own licence key.`, `ستضاف ${data.creditDays} يومًا عند استخدام مفتاح ترخيصك.`)}` : ""}</p>
        {data.claims.length > 0 && <ul className="grid gap-1 text-sm">{data.claims.map((c) => <li key={c.id} className="flex justify-between gap-2 border-b border-[var(--border)] py-1"><span>{new Date(c.claimedAt).toLocaleDateString(locale)}</span><span>{st[c.status] ?? c.status}{c.rewardDays ? ` (+${c.rewardDays} ${x("days", "يومًا")})` : ""}</span></li>)}</ul>}
      </section>
      {!data.referredBy && (
        <form onSubmit={claim} className="card grid gap-2" data-testid="referral-claim">
          <h2 className="font-medium">{x("Were you invited?", "هل دُعيت؟")}</h2>
          <p className="text-sm text-[var(--muted)]">{x("Enter the code before you redeem your licence key. The company that invited you gets 30 days.", "أدخل الرمز قبل استخدام مفتاح الترخيص. تحصل الشركة التي دعتك على 30 يومًا.")}</p>
          <div className="flex flex-wrap gap-2"><input dir="ltr" className="input min-w-0 flex-1" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD2345" aria-label={x("Referral code", "رمز الدعوة")} /><button className="btn" disabled={busy || !code.trim()}>{x("Use code", "استخدم الرمز")}</button></div>
        </form>)}
      {data.referredBy && <p className="text-sm text-[var(--muted)]">{x("This workspace was invited by another company.", "تمت دعوة مساحة العمل هذه من شركة أخرى.")}</p>}
    </div>
  );
}
