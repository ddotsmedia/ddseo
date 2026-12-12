"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { issueText, type Issue } from "@/lib/tool-text";
import { lp } from "@/lib/paths";

type Any = Record<string, any>;

/** Shared frame: one address field, a button, friendly errors, double-submit guard, and the closing licence call to action. */
function Frame({ slug, children, hint, fields }: { slug: string; hint?: ReactNode; fields?: ReactNode; children: (r: Any, locale: string) => ReactNode }) {
  const locale = useLocale();
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [r, setR] = useState<Any | null>(null);
  const lock = useRef(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null); setR(null);
    const x = await pub(`/api/public/tools/${slug}`, { url });
    if (x.ok) setR(x.data); else setErr(x.error ?? null);
    lock.current = false; setBusy(false);
  }
  return (
    <div>
      <form onSubmit={go} className="grid gap-2 sm:grid-cols-[1fr_auto]" data-testid={`tool-form-${slug}`}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="example.com" className="input min-w-0" aria-label={t2({ en: "Website address", ar: "عنوان الموقع" }, locale)} dir="ltr" />
        <button type="submit" disabled={busy} className="btn">{busy ? "…" : t2({ en: "Check", ar: "افحص" }, locale)}</button>
      </form>
      {fields}
      {hint && <p className="mt-2 text-xs text-[var(--muted)]">{hint}</p>}
      {err && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{err}</p>}
      {r && <section className="mt-6 grid gap-4" data-testid={`tool-result-${slug}`}>{children(r, locale)}<p className="text-xs text-[var(--muted)]">{r.note}</p><Cta locale={locale} /></section>}
    </div>
  );
}

function Cta({ locale }: { locale: string }) {
  return (
    <div className="card flex flex-wrap items-center gap-3 p-4">
      <p className="text-sm">{t2({ en: "Want this checked every week, with fixes?", ar: "تريد هذا الفحص كل أسبوع مع الإصلاحات؟" }, locale)}</p>
      <Link href={`${lp(locale)}/request-licence`} className="btn" data-testid="tool-cta">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجاني" }, locale)}</Link>
      <Link href={`${lp(locale)}/sign-up`} className="btn btn-ghost">{t2({ en: "Start free (no card)", ar: "ابدأ مجانًا (بلا بطاقة)" }, locale)}</Link>
    </div>
  );
}

const sevCls = (s: string) => (s === "error" ? "text-[var(--danger)]" : "text-[var(--warn)]");
function IssueList({ issues, locale }: { issues: Issue[]; locale: string }) {
  if (!issues.length) return <p className="text-sm text-[var(--accent)]">{t2({ en: "No problems found.", ar: "لم نجد مشكلات." }, locale)}</p>;
  return <ul className="grid gap-1 text-sm">{issues.map((i, n) => <li key={n} className={sevCls(i.severity)}>{i.severity === "error" ? "✕ " : "! "}{issueText(i, locale)}</li>)}</ul>;
}
const word = (s: string, locale: string) => t2(({ allowed: { en: "allowed", ar: "مسموح" }, blocked: { en: "blocked", ar: "محظور" }, unknown: { en: "unknown", ar: "غير معروف" } } as Record<string, { en: string; ar: string }>)[s] ?? { en: s, ar: s }, locale);

export function RobotsTool() {
  return <Frame slug="robots">{(r, l) => (
    <>
      <h2 className="text-xl font-semibold">{r.host}</h2>
      {!r.read && <p className="text-sm text-[var(--muted)]">{t2({ en: "We could not read robots.txt, so access is unknown for some bots.", ar: "تعذّرت قراءة robots.txt، فوصول بعض البوتات غير معروف." }, l)}</p>}
      <ul className="flex flex-wrap gap-2 text-sm">{r.bots.map((b: Any) => <li key={b.bot} className="card px-3 py-1">{b.bot}: <strong className={b.status === "blocked" ? "text-[var(--danger)]" : ""}>{word(b.status, l)}</strong></li>)}</ul>
      {r.sitemaps.length > 0 && <p className="text-sm" dir="ltr">Sitemap: {r.sitemaps.join(", ")}</p>}
    </>
  )}</Frame>;
}

export function SchemaTool() {
  const locale = useLocale();
  const [mode, setMode] = useState<"url" | "paste">("url");
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [r, setR] = useState<Any | null>(null);
  const lock = useRef(false);
  async function pasted(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null); setR(null);
    const x = await pub("/api/public/tools/schema", { jsonld: text });
    if (x.ok) setR(x.data); else setErr(x.error ?? null);
    lock.current = false; setBusy(false);
  }
  const show = (d: Any) => (
    <section className="mt-6 grid gap-4" data-testid="tool-result-schema">
      <p className="text-sm">{t2({ en: "Types found", ar: "الأنواع الموجودة" }, locale)}: <strong dir="ltr">{d.types.join(", ") || "—"}</strong> · {d.errors} {t2({ en: "errors", ar: "أخطاء" }, locale)} · {d.warnings} {t2({ en: "warnings", ar: "تحذيرات" }, locale)}</p>
      {d.blocks.length === 0 && <p className="text-sm text-[var(--muted)]">{t2({ en: "No JSON-LD found on this page.", ar: "لا توجد بيانات JSON-LD في هذه الصفحة." }, locale)}</p>}
      {d.blocks.map((b: Any, i: number) => (
        <div key={i} className="card grid gap-2 p-3">
          {!b.ok && <p className="text-sm text-[var(--danger)]">{t2({ en: "Not valid JSON", ar: "JSON غير صالح" }, locale)}: <span dir="ltr">{b.error}</span></p>}
          {b.nodes.map((n: Any, j: number) => <div key={j}><h3 className="font-medium" dir="ltr">{n.type}</h3><IssueList issues={n.issues} locale={locale} /></div>)}
        </div>
      ))}
      <p className="text-xs text-[var(--muted)]">{d.note}</p><Cta locale={locale} />
    </section>
  );
  return (
    <div>
      <div className="mb-3 flex gap-2" role="tablist">
        {(["url", "paste"] as const).map((m) => <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setR(null); setErr(null); }} className={`btn ${mode === m ? "" : "btn-ghost"}`}>{m === "url" ? t2({ en: "Check a page", ar: "افحص صفحة" }, locale) : t2({ en: "Paste JSON-LD", ar: "الصق JSON-LD" }, locale)}</button>)}
      </div>
      {mode === "url" ? <UrlSchema onResult={(d, e) => { setR(d); setErr(e); }} /> : (
        <form onSubmit={pasted} className="grid gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} required rows={8} className="input font-mono text-xs" dir="ltr" aria-label="JSON-LD" placeholder='{"@context":"https://schema.org","@type":"Organization","name":"..."}' />
          <button type="submit" disabled={busy} className="btn w-fit">{busy ? "…" : t2({ en: "Check", ar: "افحص" }, locale)}</button>
        </form>
      )}
      {err && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{err}</p>}
      {r && show(r)}
    </div>
  );
}
function UrlSchema({ onResult }: { onResult: (d: Any | null, e: string | null) => void }) {
  const locale = useLocale();
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false); const lock = useRef(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); onResult(null, null);
    const x = await pub("/api/public/tools/schema", { url });
    onResult(x.ok ? x.data : null, x.ok ? null : x.error ?? null);
    lock.current = false; setBusy(false);
  }
  return <form onSubmit={go} className="grid gap-2 sm:grid-cols-[1fr_auto]"><input value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="example.com/page" className="input min-w-0" dir="ltr" aria-label={t2({ en: "Page address", ar: "عنوان الصفحة" }, locale)} /><button type="submit" disabled={busy} className="btn">{busy ? "…" : t2({ en: "Check", ar: "افحص" }, locale)}</button></form>;
}

export function HreflangTool() {
  return <Frame slug="hreflang" hint={<>{t2({ en: "Enter a page that has language versions, for example your home page.", ar: "أدخل صفحة لها نسخ بلغات مختلفة، مثل صفحتك الرئيسية." }, useLocale())}</>}>{(r, l) => (
    <>
      <h2 className="text-lg font-semibold" dir="ltr">{r.page}</h2>
      {r.entries.length > 0 && <ul className="grid gap-1 text-sm" dir="ltr">{r.entries.map((e: Any, i: number) => <li key={i}><strong>{e.lang}</strong> → {e.href}</li>)}</ul>}
      <IssueList issues={r.issues} locale={l} />
      {r.returnLinks.length > 0 && (
        <div><h3 className="font-medium">{t2({ en: "Return links", ar: "روابط العودة" }, l)}</h3>
          <ul className="mt-1 grid gap-1 text-sm">{r.returnLinks.map((b: Any, i: number) => <li key={i} dir="ltr">{b.lang}: {b.linksBack === null ? t2({ en: "could not read", ar: "تعذّرت القراءة" }, l) : b.linksBack ? "✓" : t2({ en: "does not link back", ar: "لا يعود برابط" }, l)}</li>)}</ul></div>
      )}
    </>
  )}</Frame>;
}

const GOOGLE_TITLE = 60, GOOGLE_DESC = 158;
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
export function MetaTool() {
  const locale = useLocale();
  const [title, setTitle] = useState(""); const [desc, setDesc] = useState(""); const [host, setHost] = useState("example.com");
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const lock = useRef(false);
  async function load(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setErr(null);
    const x = await pub("/api/public/tools/meta", { url });
    if (x.ok) { setTitle(x.data.meta.title); setDesc(x.data.meta.description); setHost(x.data.host); } else setErr(x.error ?? null);
    lock.current = false; setBusy(false);
  }
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  return (
    <div className="grid gap-5">
      <form onSubmit={load} className="grid gap-2 sm:grid-cols-[1fr_auto]" data-testid="tool-form-meta">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={L("example.com/page (optional, loads its title and description)", "example.com/page (اختياري، لتحميل عنوانها ووصفها)")} className="input min-w-0" dir="ltr" aria-label={L("Page address", "عنوان الصفحة")} />
        <button type="submit" disabled={busy || !url} className="btn btn-ghost">{busy ? "…" : L("Load from page", "حمّل من الصفحة")}</button>
      </form>
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      <div className="grid gap-2">
        <label className="grid gap-1 text-sm">{L("Title", "العنوان")} <span className="text-xs text-[var(--muted)]">{title.length} / {GOOGLE_TITLE}</span><input value={title} onChange={(e) => setTitle(e.target.value)} className="input" dir="auto" data-testid="meta-title" /></label>
        <label className="grid gap-1 text-sm">{L("Description", "الوصف")} <span className="text-xs text-[var(--muted)]">{desc.length} / {GOOGLE_DESC}</span><textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} className="input" dir="auto" data-testid="meta-desc" /></label>
      </div>
      <div className="grid gap-4 md:grid-cols-2" data-testid="tool-result-meta">
        <div className="card grid gap-1 p-4" dir="ltr">
          <p className="text-xs text-[var(--muted)]">{L("Google result", "نتيجة Google")}</p>
          <p className="text-xs text-[var(--muted)]">{host}</p>
          <p className="text-lg text-blue-700" dir="auto" data-testid="meta-google-title">{cut(title || L("Your title appears here", "عنوانك يظهر هنا"), GOOGLE_TITLE)}</p>
          <p className="text-sm" dir="auto">{cut(desc || L("Your description appears here.", "وصفك يظهر هنا."), GOOGLE_DESC)}</p>
        </div>
        <div className="card grid gap-1 p-4">
          <p className="text-xs text-[var(--muted)]">{L("As a source in an AI answer", "كمصدر في إجابة ذكاء اصطناعي")}</p>
          <p className="text-sm" dir="auto">{cut(desc || L("The first clear sentence of your page is what an assistant is most likely to quote.", "أول جملة واضحة في صفحتك هي الأرجح أن يقتبسها المساعد."), 200)}</p>
          <p className="mt-1 w-fit rounded-full border border-[var(--border)] px-2 py-0.5 text-xs" dir="ltr">1 · {host}</p>
        </div>
      </div>
      <p className="text-xs text-[var(--muted)]">{L("Previews are approximations: search engines and AI assistants choose their own text and lengths, and may show something different.", "المعاينات تقريبية: محركات البحث ومساعدو الذكاء الاصطناعي يختارون نصوصهم وأطوالهم، وقد يعرضون شيئًا مختلفًا.")}</p>
      <Cta locale={locale} />
    </div>
  );
}

export function LlmsTool() {
  return <Frame slug="llms-txt">{(r, l) => (
    <>
      <h2 className="text-xl font-semibold">{r.host}</h2>
      {r.presence !== "present" ? <p className="text-sm">{r.presence === "absent" ? t2({ en: "This site has no llms.txt. That is normal: it is an optional proposal.", ar: "هذا الموقع بلا llms.txt. وهذا طبيعي: فهو مقترح اختياري." }, l) : t2({ en: "We could not tell whether llms.txt exists.", ar: "تعذّر معرفة وجود llms.txt." }, l)}</p> : (
        <>
          <p className="text-sm">{r.report.title ? <strong dir="auto">{r.report.title}</strong> : null} {r.report.summary ? <span dir="auto">— {r.report.summary}</span> : null}</p>
          <p className="text-sm text-[var(--muted)]">{r.report.links} {t2({ en: "links", ar: "رابط" }, l)} · {r.report.sections.length} {t2({ en: "sections", ar: "أقسام" }, l)} · {Math.ceil(r.report.bytes / 1024)} KB</p>
          <IssueList issues={r.report.issues} locale={l} />
          <pre className="card overflow-x-auto p-3 text-xs" dir="ltr">{r.preview}</pre>
        </>
      )}
    </>
  )}</Frame>;
}

export function SpeedTool() {
  return <Frame slug="speed">{(r, l) => (
    <>
      <h2 className="text-xl font-semibold">{r.host}</h2>
      <span className="chip w-fit">{r.method === "estimate" ? t2({ en: "Estimate, not a lab score", ar: "تقدير وليس درجة مختبر" }, l) : t2({ en: "Google PageSpeed Insights (mobile, lab)", ar: "Google PageSpeed Insights (جوال، مختبر)" }, l)}</span>
      {r.psi ? (
        <ul className="grid gap-1 text-sm">
          {([["Performance (Google)", "performanceScore", ""], ["LCP", "lcpMs", " ms"], ["CLS", "cls", ""], ["TBT", "tbtMs", " ms"], ["FCP", "fcpMs", " ms"]] as const).map(([k, f, u]) => <li key={k}>{k}: <strong dir="ltr">{r.psi[f] === null ? t2({ en: "not measured", ar: "غير مقاس" }, l) : `${Math.round(r.psi[f] * 100) / 100}${u}`}</strong></li>)}
        </ul>
      ) : (
        <ul className="grid gap-1 text-sm">
          <li>{t2({ en: "Band", ar: "الفئة" }, l)}: <strong>{t2(({ fast: { en: "fast", ar: "سريع" }, ok: { en: "okay", ar: "مقبول" }, slow: { en: "slow", ar: "بطيء" } } as Record<string, { en: string; ar: string }>)[r.estimate.band] ?? { en: "unknown", ar: "غير معروف" }, l)}</strong></li>
          <li>{t2({ en: "Response time", ar: "زمن الاستجابة" }, l)}: <span dir="ltr">{r.estimate.responseMs} ms</span></li>
          <li>{t2({ en: "Page size", ar: "حجم الصفحة" }, l)}: <span dir="ltr">{r.estimate.pageKb} KB</span></li>
          <li>{t2({ en: "Mobile viewport tag", ar: "وسم عرض الجوال" }, l)}: {r.estimate.viewport ? t2({ en: "present", ar: "موجود" }, l) : t2({ en: "missing", ar: "مفقود" }, l)}</li>
        </ul>
      )}
    </>
  )}</Frame>;
}

export function ToolByslug({ slug }: { slug: string }) {
  switch (slug) {
    case "ai-crawler-checker": return <RobotsTool />;
    case "schema-validator": return <SchemaTool />;
    case "hreflang-checker": return <HreflangTool />;
    case "title-meta-preview": return <MetaTool />;
    case "llms-txt-viewer": return <LlmsTool />;
    case "page-speed": return <SpeedTool />;
    default: return null;
  }
}
