"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post, setCtx } from "@/lib/client";
import { toast } from "@/components/toast";
import { lp } from "@/lib/paths";

type Detected = { host: string; brand: string; country: string; lang: "en" | "ar"; reachable: boolean; competitors: string[]; competitorsNeedKey: boolean };
const COUNTRIES = ["AE", "SA", "QA", "KW", "OM", "BH", "EG", "JO", "US", "GB"];
const lines = (s: string) => [...new Set(s.split("\n").map((x) => x.trim()).filter(Boolean))];

/** Three questions, one screen each, with progress dots, Back and Skip. Ends by starting the first crawl and AI check. */
export function Wizard({ org, locale }: { org: string; locale: string }) {
  const t = useTranslations("onboard");
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; upgrade?: boolean } | null>(null);
  const [site, setSite] = useState("");
  useEffect(() => { try { const s = sessionStorage.getItem("ddseo_site"); if (s) { setSite(s); sessionStorage.removeItem("ddseo_site"); } } catch { /* storage unavailable */ } }, []);
  const [det, setDet] = useState<Detected | null>(null);
  const [brand, setBrand] = useState(""), [country, setCountry] = useState("AE"), [lang, setLang] = useState<"en" | "ar">(locale === "ar" ? "ar" : "en");
  const [picked, setPicked] = useState<string[]>([]);
  const [manual, setManual] = useState("");
  const [topics, setTopics] = useState("");
  const [prompts, setPrompts] = useState(""), [keywords, setKeywords] = useState("");
  const [suggested, setSuggested] = useState(false);
  const lock = useRef(false);

  const fail = (r: { status: number; data?: { message?: string; code?: string }; error?: string }) => setErr({ text: (r.data?.code === "limit_reached" ? r.data.message : r.error) ?? t("failed"), upgrade: r.data?.code === "limit_reached" });

  async function next1(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    if (site.trim().length < 3 || !site.includes(".")) { setErr({ text: t("badSite") }); return; }
    lock.current = true; setBusy(true); setErr(null);
    const r = await post("/api/onboarding/detect", org, { site, locale });
    lock.current = false; setBusy(false);
    if (!r.ok) { r.status === 400 ? setErr({ text: t("badSite") }) : fail(r); return; }
    const d = r.data as Detected;
    setDet(d); setBrand(d.brand); setCountry(COUNTRIES.includes(d.country) ? d.country : "AE"); setLang(d.lang); setPicked(d.competitors); setStep(2);
  }
  const addManual = () => { const v = manual.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""); if (v.includes(".") && !picked.includes(v) && picked.length < 3) setPicked([...picked, v]); setManual(""); };
  async function suggest(e: React.FormEvent) {
    e.preventDefault();
    const list = topics.split(/[,\n،]/).map((x) => x.trim()).filter(Boolean).slice(0, 5);
    if (list.length === 0) { setErr({ text: t("needTopic") }); return; }
    setBusy(true); setErr(null);
    const r = await post("/api/onboarding/suggest", org, { brand, topics: list, lang });
    setBusy(false);
    if (!r.ok) { fail(r); return; }
    setPrompts(r.data.prompts.join("\n")); setKeywords(r.data.keywords.join("\n")); setSuggested(true);
  }
  async function finish(skipStep3 = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null);
    const r = await post("/api/onboarding/finish", org, { site, brand, country, lang, competitors: picked, prompts: skipStep3 ? [] : lines(prompts), keywords: skipStep3 ? [] : lines(keywords) });
    lock.current = false; setBusy(false);
    if (!r.ok) { fail(r); return; }
    setCtx(org, r.data.projectId);
    toast(r.data.crawlError ? t("startedNoCrawl") : t("started"), r.data.crawlError ? "error" : "ok");
    router.push(`${lp(locale)}/dashboard`); router.refresh();
  }

  const dots = (
    <ol className="mb-5 flex items-center justify-center gap-2" aria-label={t("progress", { n: step })} data-testid="onboard-dots">
      {[1, 2, 3].map((n) => <li key={n} aria-current={n === step ? "step" : undefined} className={`h-2.5 w-2.5 rounded-full ${n === step ? "bg-[var(--accent)]" : n < step ? "bg-[var(--accent)] opacity-50" : "bg-[var(--border)]"}`} />)}
    </ol>
  );
  const back = <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); setStep(step - 1); }}>{t("back")}</button>;
  const errBox = err && <p role="alert" className="text-sm text-[var(--danger)]">{err.text}{err.upgrade && <> <a className="font-medium underline" href={`${lp(locale)}/dashboard/plan`}>{t("upgrade")}</a></>}</p>;

  return (
    <section className="mx-auto w-full max-w-xl" data-testid="onboarding">
      {dots}
      <div className="card grid gap-4">
        {step === 1 && (
          <form onSubmit={next1} className="grid gap-3" data-testid="onboard-step1">
            <h1 className="text-2xl font-semibold">{t("q1")}</h1>
            <p className="text-sm text-[var(--muted)]">{t("q1sub")}</p>
            <input value={site} onChange={(e) => setSite(e.target.value)} className="input text-start" dir="ltr" placeholder="example.com" aria-label={t("q1")} inputMode="url" autoComplete="url" required />
            {errBox}
            <div className="flex justify-end"><button className="btn" disabled={busy}>{busy ? t("checking") : t("next")}</button></div>
          </form>
        )}
        {step === 2 && det && (
          <div className="grid gap-3" data-testid="onboard-step2">
            <h1 className="text-2xl font-semibold">{t("q2")}</h1>
            <div className="grid gap-2 rounded-lg border border-[var(--border)] p-3 text-sm">
              <p className="font-medium">{t("detected", { host: det.host })}</p>
              <label className="grid gap-1">{t("brand")}<input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={120} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">{t("country")}<select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label className="grid gap-1">{t("language")}<select className="input" value={lang} onChange={(e) => setLang(e.target.value as "en" | "ar")}><option value="en">English</option><option value="ar">العربية</option></select></label>
              </div>
              {!det.reachable && <p className="text-xs text-[var(--muted)]">{t("unreachable")}</p>}
            </div>
            <p className="text-sm text-[var(--muted)]">{det.competitorsNeedKey ? t("q2noKey") : t("q2sub")}</p>
            {det.competitorsNeedKey && <p className="text-xs text-[var(--muted)]" data-testid="competitor-tip">{t("q2tip")}</p>}
            <ul className="grid gap-1">{picked.map((c) => <li key={c} className="flex items-center justify-between rounded border border-[var(--border)] px-3 py-1.5 text-sm"><span dir="ltr">{c}</span><button type="button" className="text-[var(--danger)]" onClick={() => setPicked(picked.filter((x) => x !== c))} aria-label={t("remove", { c })}>×</button></li>)}</ul>
            {picked.length < 3 && <div className="flex gap-2"><input className="input min-w-0 flex-1" dir="ltr" value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManual(); } }} placeholder="competitor.com" aria-label={t("addRival")} /><button type="button" className="btn btn-ghost" onClick={addManual}>{t("add")}</button></div>}
            {errBox}
            <div className="flex items-center justify-between gap-2">{back}<div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => finish(true)}>{t("startNow")}</button><button type="button" className="btn btn-ghost" onClick={() => { setPicked([]); setStep(3); }}>{t("skip")}</button><button type="button" className="btn" onClick={() => setStep(3)}>{t("next")}</button></div></div>
          </div>
        )}
        {step === 3 && (
          <div className="grid gap-3" data-testid="onboard-step3">
            <h1 className="text-2xl font-semibold">{t("q3")}</h1>
            <p className="text-sm text-[var(--muted)]">{t("q3sub")}</p>
            <form onSubmit={suggest} className="flex gap-2"><input className="input min-w-0 flex-1" value={topics} onChange={(e) => setTopics(e.target.value)} placeholder={t("topicsPlaceholder")} aria-label={t("q3")} /><button className="btn btn-ghost" disabled={busy}>{t("suggest")}</button></form>
            {suggested && (
              <div className="grid gap-3">
                <label className="grid gap-1 text-sm">{t("prompts")}<textarea className="input min-h-28" value={prompts} onChange={(e) => setPrompts(e.target.value)} /></label>
                <label className="grid gap-1 text-sm">{t("keywords")}<textarea className="input min-h-24" dir="ltr" value={keywords} onChange={(e) => setKeywords(e.target.value)} /></label>
                <p className="chip chip-neutral w-fit text-xs" data-testid="template-note">{t("templateNote")}</p>
                <p className="text-xs text-[var(--muted)]">{t("planHint")}</p>
              </div>
            )}
            {errBox}
            <div className="flex items-center justify-between gap-2">{back}<div className="flex gap-2"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => finish(true)}>{t("skipStart")}</button><button type="button" className="btn" disabled={busy || !suggested} onClick={() => finish(false)}>{busy ? t("starting") : t("start")}</button></div></div>
          </div>
        )}
      </div>
    </section>
  );
}
