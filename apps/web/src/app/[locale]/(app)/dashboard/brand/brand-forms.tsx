"use client";
import { useState } from "react";
import { get, put } from "@/lib/client";
import { t2 } from "@/lib/public-content";

const lines = (s: FormDataEntryValue | null) => String(s ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={m.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{m.text}</p> : null);

export function FactsForm({ org, project, facts, locale }: { org: string; project: string; facts: Record<string, any> | null; locale: string }) {
  const [msg, setMsg] = useState<Msg>(null); const [issues, setIssues] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    const f = new FormData(e.currentTarget);
    const amount = Number(f.get("amount"));
    const r = await put(`/api/projects/${project}/brand-facts`, org, {
      name: f.get("name"), url: f.get("url"), services: lines(f.get("services")), locations: lines(f.get("locations")), phone: f.get("phone"), email: f.get("email"), hours: f.get("hours"),
      ...(amount > 0 ? { priceFrom: { amount, currency: String(f.get("currency") || "AED").toUpperCase() } } : {}), sameAs: lines(f.get("sameAs")),
    });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: L("Saved.", "تم الحفظ.") }); setIssues(r.data.issues ?? []); } else setMsg({ ok: false, text: r.error ?? "" });
  }
  const v = (k: string) => facts?.[k] ?? "";
  return (
    <form onSubmit={save} className="card grid max-w-xl gap-3">
      <label className="grid gap-1 text-sm">{L("Brand name", "اسم العلامة")}<input name="name" required defaultValue={v("name")} className="input" /></label>
      <label className="grid gap-1 text-sm">{L("Website", "الموقع")}<input name="url" required defaultValue={v("url")} placeholder="https://" className="input" /></label>
      <label className="grid gap-1 text-sm">{L("Services (one per line)", "الخدمات (سطر لكل خدمة)")}<textarea name="services" rows={3} defaultValue={(facts?.services ?? []).join("\n")} className="input" /></label>
      <label className="grid gap-1 text-sm">{L("Locations (one per line)", "المواقع (سطر لكل موقع)")}<textarea name="locations" rows={2} defaultValue={(facts?.locations ?? []).join("\n")} className="input" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{L("Phone", "الهاتف")}<input name="phone" defaultValue={v("phone")} className="input" /></label>
        <label className="grid gap-1 text-sm">Email<input name="email" defaultValue={v("email")} className="input" /></label>
      </div>
      <label className="grid gap-1 text-sm">{L("Opening hours", "ساعات العمل")}<input name="hours" defaultValue={v("hours")} className="input" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{L("Price from", "السعر يبدأ من")}<input name="amount" type="number" min="0" step="any" defaultValue={facts?.priceFrom?.amount ?? ""} className="input" /></label>
        <label className="grid gap-1 text-sm">{L("Currency", "العملة")}<input name="currency" maxLength={3} defaultValue={facts?.priceFrom?.currency ?? "AED"} className="input" /></label>
      </div>
      <label className="grid gap-1 text-sm">{L("Official profiles (sameAs, one URL per line)", "الحسابات الرسمية (sameAs، رابط لكل سطر)")}<textarea name="sameAs" rows={3} defaultValue={(facts?.sameAs ?? []).join("\n")} className="input" /></label>
      <button disabled={busy} className="btn w-fit">{L("Save facts", "حفظ الحقائق")}</button>
      <Note m={msg} />
      {issues.length > 0 && <ul className="text-sm text-[var(--warn)]">{issues.map((i) => <li key={i}>• {i}</li>)}</ul>}
    </form>
  );
}

export function Publisher({ org, project, locale }: { org: string; project: string; locale: string }) {
  const [out, setOut] = useState<{ jsonLd: unknown; llmsTxt: string; issues: string[]; note: string } | null>(null); const [err, setErr] = useState<string | null>(null);
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  async function build() {
    setErr(null);
    const d = await get(`/api/projects/${project}/brand-facts/publish`, org);
    if (d) setOut(d); else { setOut(null); setErr(L("Save your brand facts first.", "احفظ حقائق علامتك أولًا.")); }
  }
  return (
    <div className="card grid gap-3">
      <h2 className="font-medium">{L("Draft JSON-LD and llms.txt", "مسودة JSON-LD وllms.txt")}</h2>
      <button type="button" onClick={build} className="btn w-fit">{L("Generate draft", "أنشئ المسودة")}</button>
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      {out && <>
        <p className="text-xs text-[var(--muted)]">{out.note}</p>
        <pre className="max-h-64 overflow-auto rounded bg-[var(--background)] p-2 text-xs" dir="ltr">{JSON.stringify(out.jsonLd, null, 2)}</pre>
        <pre className="max-h-48 overflow-auto rounded bg-[var(--background)] p-2 text-xs" dir="ltr">{out.llmsTxt}</pre>
      </>}
    </div>
  );
}

export function Templates({ org, locale }: { org: string; locale: string }) {
  const [list, setList] = useState<string[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  async function go(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const q = new URLSearchParams({ category: String(f.get("category")), audience: String(f.get("audience")), lang: String(f.get("lang")) });
    if (f.get("city")) q.set("city", String(f.get("city")));
    const d = await get(`/api/prompt-templates?${q}`, org);
    if (d) { setList(d.prompts); setErr(null); } else setErr(L("Enter a category and an audience.", "أدخل الفئة والجمهور."));
  }
  return (
    <form onSubmit={go} className="card grid max-w-xl gap-3">
      <h2 className="font-medium">{L("Prompt ideas (“best X for Y”)", "أفكار أسئلة («أفضل X لـ Y»)")}</h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{L("Category", "الفئة")}<input name="category" required className="input" /></label>
        <label className="grid gap-1 text-sm">{L("Audience", "الجمهور")}<input name="audience" required className="input" /></label>
        <label className="grid gap-1 text-sm">{L("City (optional)", "المدينة (اختياري)")}<input name="city" className="input" /></label>
        <label className="grid gap-1 text-sm">{L("Language", "اللغة")}<select name="lang" defaultValue={locale} className="input"><option value="en">English</option><option value="ar">العربية</option></select></label>
      </div>
      <button className="btn w-fit">{L("Generate prompts", "أنشئ الأسئلة")}</button>
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      {list && <ul className="grid gap-1 text-sm">{list.map((p) => <li key={p}>• {p}</li>)}</ul>}
    </form>
  );
}

type Match = { id: string; name?: string; label?: string; description?: string | null; url?: string | null; exactName: boolean; sameSite?: boolean };
type Part = { status: string; matches: Match[]; exact: boolean };
export function EntityCheck({ org, project, locale }: { org: string; project: string; locale: string }) {
  const [r, setR] = useState<{ wikidata: Part; knowledgeGraph: Part; checklist: string[] } | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  async function run() {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/projects/${project}/entity-check?lang=${locale}`, { credentials: "include", headers: { "x-org-id": org }, cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok) setR(data); else { setR(null); setErr(data?.message ?? L("Could not run the check. Try again shortly.", "تعذّر تنفيذ الفحص. حاول لاحقًا.")); }
    } catch { setErr(L("Could not reach the server. Try again shortly.", "تعذّر الوصول إلى الخادم. حاول لاحقًا.")); }
    setBusy(false);
  }
  const status = (p: Part) => p.status === "ok" ? (p.exact ? L("Found — name matches", "موجود — الاسم مطابق") : L("Found — no exact match", "موجود — دون تطابق تام")) : p.status === "no_data" ? L("Not found", "غير موجود") : p.status === "not_configured" ? L("Not set up (needs a Google API key)", "غير مُفعّل (يتطلب مفتاح Google API)") : L("Could not check", "تعذّر الفحص");
  return (
    <div className="card grid gap-3">
      <h2 className="font-medium">{L("Entity check (Wikidata and Google Knowledge Graph)", "فحص الكيان (Wikidata وGoogle Knowledge Graph)")}</h2>
      <p className="text-xs text-[var(--muted)]">{L("Sends only your brand name to Wikidata and Google, when you press the button.", "يرسل اسم علامتك فقط إلى Wikidata وGoogle عند الضغط على الزر.")}</p>
      <button type="button" onClick={run} disabled={busy} className="btn w-fit">{L("Check entities", "افحص الكيانات")}</button>
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      {r && <>
        <ul className="grid gap-1 text-sm"><li>Wikidata: {status(r.wikidata)}</li><li>Google Knowledge Graph: {status(r.knowledgeGraph)}</li></ul>
        {[...r.wikidata.matches, ...r.knowledgeGraph.matches].length > 0 && <ul className="grid gap-1 text-xs text-[var(--muted)]">{[...r.wikidata.matches, ...r.knowledgeGraph.matches].map((m) => <li key={m.id}>{m.label ?? m.name} ({m.id}){m.description ? ` — ${m.description}` : ""}</li>)}</ul>}
        <ul className="grid gap-1 text-sm">{r.checklist.map((c) => <li key={c}>• {c}</li>)}</ul>
      </>}
    </div>
  );
}
