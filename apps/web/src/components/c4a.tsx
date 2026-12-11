"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { get, patch, post } from "@/lib/client";
import { toast } from "./toast";

type Batch = { id: string; kind: string; groupKey: string; title: string; status: string; payload: { rows: { from: string; to: string; hops: number }[]; loops: string[]; needsTarget: string[] } };
type Canon = { id: string; title: string; status: string; payload: { ruleId: string; plan: { target: string | null; reason: string; members: { url: string; pointsTo: string | null }[] } } };
type Cwv = { source: string; sample: boolean; note: string; pages: { url: string; device: string; status: "ok" | "no_data"; lcp: { ms: number | null; rating: string | null }; cls: { value: number | null; rating: string | null }; inp: { ms: number | null; rating: string | null }; fixes: { fixId: string; text: string; estimatedSavingMs: number | null; estimatedSavingBytes: number | null }[] }[] };
type Audit = { steps: { key: string; status: "ok" | "issues" | "no_data"; issueCount: number; top: { severity: string; count: number; title: string; fix: string }[]; fix: string | null }[]; plan: { title: string; fix: string; count: number }[] };
const FORMATS = ["nginx", "apache", "cloudflare", "vercel", "netlify", "wordpress"] as const;

/** Shared row actions: approve or dismiss an approval-queue item. Nothing is applied to the customer site. */
async function decide(project: string, org: string, id: string, status: string, router: ReturnType<typeof useRouter>, ok: string) {
  const r = await patch(`/api/projects/${project}/fix-queue/${id}`, org, { status });
  if (r.ok) { toast(ok); router.refresh(); } else toast(r.error ?? "", "error");
}

export function RedirectCleanup({ org, project, locale, batches, canWrite }: { org: string; project: string; locale: string; batches: Batch[]; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [format, setFormat] = useState<string>("nginx");
  const [preview, setPreview] = useState<{ body: string; note: string; rules: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const batch = batches[0];
  async function build() { setBusy(true); const r = await post(`/api/projects/${project}/redirect-cleanup/suggest`, org); setBusy(false); if (r.ok) { toast(x("Batch updated", "تم تحديث الدفعة")); router.refresh(); } else toast(r.error ?? "", "error"); }
  async function show(id: string, f: string) { const r = await get(`/api/projects/${project}/fix-queue/${id}/export?format=${f}&preview=1`, org); if (r?.body !== undefined) setPreview({ body: r.body, note: r.note, rules: r.rules }); else toast(x("Preview failed", "تعذر المعاينة"), "error"); }
  async function download(id: string, f: string) {
    const res = await fetch(`/api/projects/${project}/fix-queue/${id}/export?format=${f}`, { credentials: "include", headers: { "x-org-id": org } });
    if (!res.ok) { toast(x("Approve the batch first.", "اعتمد الدفعة أولاً."), "error"); return; }
    const url = URL.createObjectURL(await res.blob()); const a = document.createElement("a"); a.href = url; a.download = `ddseo-${f}`; a.click(); URL.revokeObjectURL(url);
  }
  return (
    <div className="grid gap-4" data-testid="redirect-cleanup">
      {canWrite && <button type="button" className="btn w-fit" disabled={busy} onClick={build}>{x("Build redirect batch", "أنشئ دفعة التحويلات")}</button>}
      {!batch && <p className="card text-sm text-[var(--muted)]">{x("No batch yet. Run a crawl, then build the batch. Chains are collapsed to one hop; broken URLs get the closest live page.", "لا دفعة بعد. شغّل فحصاً ثم أنشئ الدفعة. تُختصر السلاسل إلى قفزة واحدة، وتحصل الروابط المعطلة على أقرب صفحة حية.")}</p>}
      {batch && (
        <article className="card" data-testid="redirect-batch">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{batch.title}</h2><span className={`chip ${batch.status === "approved" ? "chip-pass" : "chip-neutral"}`}>{batch.status === "proposed" ? x("Waiting for you", "بانتظارك") : batch.status === "approved" ? x("Approved", "معتمدة") : x("Dismissed", "مرفوضة")}</span></div>
          <p className="mt-2 text-xs text-[var(--muted)]">{x("Observed from the latest crawl; the closest-page match is an estimate for you to check.", "مشاهدة من آخر فحص؛ مطابقة أقرب صفحة تقدير تراجعه بنفسك.")}</p>
          <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-start"><th className="text-start">{x("From", "من")}</th><th className="text-start">{x("To (one hop)", "إلى (قفزة واحدة)")}</th><th className="text-start">{x("Hops removed", "قفزات محذوفة")}</th></tr></thead>
            <tbody>{batch.payload.rows.map((r) => <tr key={r.from}><td className="break-all" dir="ltr">{r.from}</td><td className="break-all" dir="ltr">{r.to}</td><td>{r.hops}</td></tr>)}</tbody></table></div>
          {batch.payload.needsTarget.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer">{x(`${batch.payload.needsTarget.length} broken URL(s) need a person to choose the target`, `${batch.payload.needsTarget.length} رابط معطل يحتاج من يختار الهدف`)}</summary><ul className="mt-1 grid gap-0.5" dir="ltr">{batch.payload.needsTarget.map((u) => <li key={u} className="break-all">{u}</li>)}</ul></details>}
          {batch.payload.loops.length > 0 && <p className="mt-2 text-sm text-red-600">{x(`${batch.payload.loops.length} redirect loop(s) left out: fix them first.`, `${batch.payload.loops.length} حلقة تحويل مستبعدة: أصلحها أولاً.`)}</p>}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">{x("Format", "الصيغة")}<select className="input" value={format} onChange={(e) => setFormat(e.target.value)}>{FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
            <button type="button" className="btn btn-ghost" onClick={() => show(batch.id, format)}>{x("Preview", "معاينة")}</button>
            {batch.status === "approved" && <button type="button" className="btn btn-ghost" onClick={() => download(batch.id, format)}>{x("Download", "تنزيل")}</button>}
            {canWrite && batch.status === "proposed" && <><button type="button" className="btn" onClick={() => decide(project, org, batch.id, "approved", router, x("Approved", "تم الاعتماد"))}>{x("Approve batch", "اعتماد الدفعة")}</button><button type="button" className="btn btn-ghost" onClick={() => decide(project, org, batch.id, "dismissed", router, x("Dismissed", "تم الرفض"))}>{x("Dismiss", "رفض")}</button></>}
          </div>
          {preview && <div className="mt-3"><p className="text-xs text-[var(--muted)]">{preview.note} ({preview.rules})</p><pre className="mt-1 max-h-72 overflow-auto rounded bg-[var(--surface-2,#f4f4f5)] p-2 text-xs" dir="ltr">{preview.body || x("No rules in this format.", "لا قواعد بهذه الصيغة.")}</pre></div>}
          <p className="mt-3 text-xs text-[var(--muted)]">{x("DDSEO never applies redirects. Approving records your decision and unlocks the file for your developer or platform.", "لا يطبّق DDSEO أي تحويل. الاعتماد يسجل قرارك ويفتح الملف لمطوّرك أو لمنصتك.")}</p>
        </article>
      )}
    </div>
  );
}

export function FixList({ org, project, locale, cwv, duplicates, canWrite }: { org: string; project: string; locale: string; cwv: Cwv | null; duplicates: Canon[]; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [busy, setBusy] = useState(false);
  const rating = (r: string | null) => (r === "good" ? x("Good", "جيد") : r === "needs_work" ? x("Needs work", "يحتاج عملاً") : r === "poor" ? x("Poor", "سيئ") : x("No data", "لا بيانات"));
  async function suggest() { setBusy(true); const r = await post(`/api/projects/${project}/duplicate-fixes/suggest`, org); setBusy(false); if (r.ok) { toast(x("Duplicate groups updated", "تم تحديث مجموعات التكرار")); router.refresh(); } else toast(r.error ?? "", "error"); }
  return (
    <div className="grid gap-4" data-testid="fix-list">
      <section className="grid gap-3" aria-labelledby="cwv-h">
        <h2 id="cwv-h" className="font-medium">{x("Speed fixes per page", "إصلاحات السرعة لكل صفحة")}</h2>
        {cwv?.sample && <p className="chip chip-neutral w-fit" data-testid="sample-badge">{x("Sample data", "بيانات عينة")}</p>}
        {cwv && <p className="text-xs text-[var(--muted)]">{cwv.note}</p>}
        {(cwv?.pages ?? []).map((p) => (
          <article key={`${p.url}-${p.device}`} className="card" data-testid="cwv-page">
            <p className="break-all font-medium" dir="ltr">{p.url} <span className="text-xs text-[var(--muted)]">({p.device})</span></p>
            {p.status === "no_data" ? <p className="mt-1 text-sm text-[var(--muted)]">{x("No speed data yet.", "لا بيانات سرعة بعد.")}</p> : (
              <>
                <p className="mt-1 text-sm">{x("LCP", "LCP")}: {p.lcp.ms ?? "-"} ms · {rating(p.lcp.rating)} · {x("CLS", "CLS")}: {p.cls.value ?? "-"} · {rating(p.cls.rating)} · {x("INP", "INP")}: {p.inp.ms ?? "-"} ms · {rating(p.inp.rating)}</p>
                <ol className="mt-2 grid list-decimal gap-1 ps-5 text-sm">{p.fixes.map((f) => <li key={f.fixId}>{f.text} <span className="text-[var(--muted)]">({f.estimatedSavingMs != null ? x(`est. ${f.estimatedSavingMs} ms saved`, `توفير تقديري ${f.estimatedSavingMs} ms`) : x("saving not measured", "التوفير غير مقاس")})</span></li>)}</ol>
              </>
            )}
          </article>
        ))}
      </section>
      <section className="grid gap-3" aria-labelledby="dup-h">
        <h2 id="dup-h" className="font-medium">{x("Duplicate groups and canonical target", "مجموعات التكرار والرابط المعياري")}</h2>
        {canWrite && <button type="button" className="btn w-fit" disabled={busy} onClick={suggest}>{x("Find duplicate groups", "ابحث عن مجموعات مكررة")}</button>}
        {duplicates.length === 0 && <p className="card text-sm text-[var(--muted)]">{x("No duplicate groups yet. Run a crawl, then press Find duplicate groups.", "لا مجموعات مكررة بعد. شغّل فحصاً ثم اضغط البحث.")}</p>}
        {duplicates.map((d) => (
          <article key={d.id} className="card" data-testid="canonical-group">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{d.title}</h3><span className={`chip ${d.status === "approved" ? "chip-pass" : "chip-neutral"}`}>{d.status === "proposed" ? x("Waiting for you", "بانتظارك") : d.status === "approved" ? x("Approved", "معتمد") : x("Dismissed", "مرفوض")}</span></div>
            <p className="mt-2 text-sm"><b>{x("Canonical target", "الرابط المعياري")}:</b> <span className="break-all" dir="ltr">{d.payload.plan.target ?? x("none: a person must choose", "لا يوجد: يختار شخص")}</span></p>
            <p className="text-xs text-[var(--muted)]">{d.payload.plan.reason}</p>
            <ul className="mt-2 grid gap-0.5 text-sm" dir="ltr">{d.payload.plan.members.map((m) => <li key={m.url} className="break-all">{m.url} {m.pointsTo ? `→ ${m.pointsTo}` : ""}</li>)}</ul>
            {canWrite && d.status === "proposed" && <div className="mt-2 flex gap-2"><button type="button" className="btn" onClick={() => decide(project, org, d.id, "approved", router, x("Approved", "تم الاعتماد"))}>{x("Approve target", "اعتماد الهدف")}</button><button type="button" className="btn btn-ghost" onClick={() => decide(project, org, d.id, "dismissed", router, x("Dismissed", "تم الرفض"))}>{x("Dismiss", "رفض")}</button></div>}
          </article>
        ))}
        <p className="text-xs text-[var(--muted)]">{x("Approving records the target. Add the canonical tag yourself or ask your developer; DDSEO never edits the page.", "الاعتماد يسجل الهدف. أضف وسم الرابط المعياري بنفسك أو اطلب من مطوّرك؛ لا يعدّل DDSEO الصفحة أبداً.")}</p>
      </section>
    </div>
  );
}

export function ClientAuditView({ locale, audit }: { locale: string; audit: Audit }) {
  const x = bi(locale);
  const label: Record<string, { en: string; ar: string }> = {
    crawl: { en: "1 Crawl", ar: "1 الزحف" }, speed: { en: "2 Speed and mobile", ar: "2 السرعة والجوال" }, titles: { en: "3 Titles and headings", ar: "3 العناوين والترويسات" },
    content: { en: "4 Content gaps", ar: "4 فجوات المحتوى" }, links: { en: "5 Links and indexing", ar: "5 الروابط والفهرسة" }, plan: { en: "6 Action plan", ar: "6 خطة العمل" },
  };
  const statusText = (s: string) => (s === "ok" ? x("No issues found", "لا مشكلات") : s === "issues" ? x("Issues found", "مشكلات") : x("No data yet (not measured, not zero)", "لا بيانات بعد (لم تُقس، وليست صفراً)"));
  return (
    <div className="grid gap-3" data-testid="client-audit">
      {audit.steps.map((s) => (
        <article key={s.key} className="card" data-testid="audit-step">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{x(label[s.key]!.en, label[s.key]!.ar)}</h2><span className={`chip ${s.status === "ok" ? "chip-pass" : "chip-neutral"}`}>{statusText(s.status)}</span></div>
          {s.top.length > 0 && <ul className="mt-2 grid list-disc gap-0.5 ps-5 text-sm">{s.top.map((t) => <li key={t.title}>{t.title} ({t.count})</li>)}</ul>}
          {s.fix && <p className="mt-2 text-sm"><b>{x("Fix", "الإصلاح")}:</b> {s.fix}</p>}
        </article>
      ))}
      <button type="button" className="btn btn-ghost w-fit" onClick={() => window.print()}>{x("Print or save as PDF", "طباعة أو حفظ PDF")}</button>
    </div>
  );
}

