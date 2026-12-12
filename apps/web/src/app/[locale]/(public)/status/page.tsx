import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { PageTitle } from "@/components/site-ui";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
const T = { en: "Status", ar: "الحالة" }, D = { en: "Is ddotsseo.com up? Our own check of the website and the API.", ar: "هل ddotsseo.com يعمل؟ فحصنا الذاتي للموقع وواجهة API." };
export const generateMetadata = seo("/status", T, D);
export const dynamic = "force-dynamic";

type S = { api: boolean | null; web: boolean | null; checkedAt: string | null; responseMs: number | null; uptime30d: number | null; samples30d: number; days: { day: string; checks: number; ok: number }[]; note: string };
async function load(): Promise<S | null> {
  try { const r = await Promise.race([fetch(`${API}/api/public/status`, { cache: "no-store" }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000))]); return r.ok ? await r.json() : null; } catch { return null; }
}

export default async function Status({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const s = await load();
  const L = (en: string, ar: string) => t2({ en, ar }, locale);
  const state = (v: boolean | null) => (v === null ? L("No data yet", "لا توجد بيانات بعد") : v ? L("Operational", "يعمل") : L("Problem", "مشكلة"));
  const cls = (v: boolean | null) => (v === null ? "text-[var(--muted)]" : v ? "text-[var(--accent)]" : "text-[var(--danger)]");
  return (
    <div className="max-w-2xl">
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      {!s ? <p role="alert" className="card p-4 text-[var(--danger)]">{L("We could not reach the status service just now. If you can read this page, the website itself is up.", "تعذّر الوصول إلى خدمة الحالة الآن. إن كنت تقرأ هذه الصفحة فالموقع نفسه يعمل.")}</p> : (
        <div className="grid gap-4" data-testid="status">
          <ul className="grid gap-3 sm:grid-cols-2">
            <li className="card"><p className="text-sm text-[var(--muted)]">{L("Website (ddotsseo.com)", "الموقع (ddotsseo.com)")}</p><p className={`text-lg font-semibold ${cls(s.web)}`} data-testid="status-web">{state(s.web)}</p></li>
            <li className="card"><p className="text-sm text-[var(--muted)]">{L("API and database", "واجهة API وقاعدة البيانات")}</p><p className={`text-lg font-semibold ${cls(s.api)}`} data-testid="status-api">{state(s.api)}</p></li>
          </ul>
          <p className="text-sm">{L("Uptime, last 30 days", "مدة التشغيل، آخر 30 يومًا")}: <strong dir="ltr">{s.uptime30d === null ? L("not enough samples yet", "عيّنات غير كافية بعد") : `${s.uptime30d}%`}</strong> <span className="text-[var(--muted)]">({s.samples30d} {L("samples", "عيّنة")})</span></p>
          {s.days.length > 0 && <ul className="flex flex-wrap gap-1" aria-label={L("Daily results", "النتائج اليومية")}>{s.days.map((d) => <li key={d.day} title={`${d.day}: ${d.ok}/${d.checks}`} className={`h-6 w-3 rounded-sm ${d.ok === d.checks ? "bg-[var(--accent)]" : "bg-[var(--danger)]"}`} />)}</ul>}
          <p className="text-xs text-[var(--muted)]">{s.note}</p>
        </div>
      )}
    </div>
  );
}
