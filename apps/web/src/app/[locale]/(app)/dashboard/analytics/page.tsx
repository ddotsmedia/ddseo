import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { UpdateTimeline } from "@/components/p2-misc";

type Metric = { id: string; label: string; value: number | null; previous: number | null; unit: "count" | "ratio"; source: string; denominator?: number | null };
type Res = { days: number; journey: { key: string; title: string; metrics: Metric[] }[] };
const AR: Record<string, string> = { found: "يُعثر عليك في البحث", cited: "يذكرك الذكاء الاصطناعي", visited: "زيارات", chosen: "اختيارك (عملاء وإيراد)" };

export default async function Analytics({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ days?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const days = ["7", "28", "90"].includes(sp.days ?? "") ? sp.days! : "28";
  const res = await apiGet<Res>(`/api/projects/${project}/analytics?days=${days}`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const show = (m: Metric, v: number | null) => v === null ? "—" : m.unit === "ratio" ? `${(Math.round(v * 1000) / 10).toLocaleString(locale)}%` : v.toLocaleString(locale);
  const delta = (m: Metric) => m.value === null || m.previous === null || m.previous === 0 ? null : Math.round(((m.value - m.previous) / m.previous) * 100);
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{ar ? "التحليلات الموحدة" : "Unified analytics"}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">{ar ? "رحلة العميل من البحث إلى الاختيار. لكل مرحلة مقاييسها ومصدرها، بلا درجة إجمالية." : "The customer journey from search to choice. Each stage shows its own metrics and source, with no combined score."}</p>
        </div>
        <nav className="flex gap-1 text-sm" aria-label="window">{["7", "28", "90"].map((d) => <a key={d} href={`?days=${d}`} className={`btn ${d === days ? "" : "btn-ghost"}`}>{d} {ar ? "يومًا" : "days"}</a>)}</nav>
      </div>
      <ol className="grid gap-4 lg:grid-cols-4">
        {res.data.journey.map((s, i) => (
          <li key={s.key} className="card">
            <div className="text-xs text-[var(--muted)]">{i + 1} / 4</div>
            <h2 className="mb-2 font-medium">{ar ? AR[s.key] : s.title}</h2>
            <dl className="grid gap-2 text-sm">
              {s.metrics.map((m) => { const d = delta(m); return (
                <div key={m.id}>
                  <dt className="text-xs text-[var(--muted)]">{m.label}</dt>
                  <dd className="text-xl font-semibold">{show(m, m.value)}{m.denominator ? <span className="text-xs font-normal text-[var(--muted)]"> / {m.denominator}</span> : null}</dd>
                  <dd className="text-xs text-[var(--muted)]">{d !== null ? `${d > 0 ? "+" : ""}${d}% ${ar ? "عن الفترة السابقة" : "vs previous period"} · ` : ""}{m.source}</dd>
                </div>
              ); })}
            </dl>
          </li>
        ))}
      </ol>
      <p className="text-xs text-[var(--muted)]">{ar ? "«—» تعني لا توجد بيانات (وليست صفرًا). ربط Search Console وGA4 يملأ المراحل." : "“—” means no data (not zero). Connect Search Console and GA4 to fill the stages. Figures show association over time, not proven cause."}</p>
      <UpdateTimeline org={org} project={project} locale={locale} days={Number(days) === 7 ? 28 : Number(days) === 28 ? 90 : 180} />
    </section>
  );
}
