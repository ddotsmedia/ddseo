"use client";
import { useState } from "react";
import { adminCall } from "@/components/admin-call";
import { bi } from "@/lib/bi";
import { CopyButton } from "@/components/copy-button";

export function OutreachLinks({ locale }: { locale: string }) {
  const x = bi(locale);
  const [sites, setSites] = useState(""), [campaign, setCampaign] = useState("outreach"), [lang, setLang] = useState(locale === "ar" ? "ar" : "en");
  const [res, setRes] = useState<{ links: { site: string; url: string | null }[]; invalid: number } | null>(null), [err, setErr] = useState("");
  async function go(e: React.FormEvent) { e.preventDefault(); setErr(""); const r = await adminCall("/api/admin/outreach-links", "POST", { sites, campaign, locale: lang }); if (r.ok) setRes(r.data); else setErr(r.error ?? ""); }
  const all = res?.links.filter((l) => l.url).map((l) => `${l.site}\t${l.url}`).join("\n") ?? "";
  return (
    <div className="grid gap-4">
      <form onSubmit={go} className="card grid max-w-2xl gap-3" data-testid="outreach-form">
        <label className="grid gap-1 text-sm">{x("Websites (one per line, up to 100)", "المواقع (موقع في كل سطر حتى 100)")}<textarea rows={6} required className="input" dir="ltr" value={sites} onChange={(e) => setSites(e.target.value)} placeholder="example.com" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">{x("Campaign name (utm_campaign)", "اسم الحملة (utm_campaign)")}<input className="input" value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={40} /></label>
          <label className="grid gap-1 text-sm">{x("Language", "اللغة")}<select className="input" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="ar">العربية</option></select></label>
        </div>
        <button className="btn w-fit">{x("Make links", "أنشئ الروابط")}</button>
        {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      </form>
      {res && (
        <div className="card" data-testid="outreach-result">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{res.links.length - res.invalid} {x("links", "رابط")}{res.invalid ? ` · ${res.invalid} ${x("not valid", "غير صالح")}` : ""}</h2><CopyButton text={all} label={x("Copy all", "نسخ الكل")} /></div>
          <ul className="mt-2 grid gap-1 text-sm">{res.links.map((l) => <li key={l.site} className="break-all" dir="ltr">{l.url ?? <span className="text-[var(--danger)]">{l.site}: {x("not a valid website", "ليس موقعًا صالحًا")}</span>}</li>)}</ul>
        </div>)}
    </div>
  );
}
