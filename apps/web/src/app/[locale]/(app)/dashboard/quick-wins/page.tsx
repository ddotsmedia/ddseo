import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { lp } from "@/lib/paths";

type Row = { keyword: string; position: number; url: string | null; gap: number; source: string; impressions: number | null; clicks: number | null; info_class: string };

export default async function QuickWins({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const res = org && project ? await apiGet<{ items: Row[]; sources: { rankTracker: boolean; searchConsole: boolean }; note: string }>(`/api/projects/${project}/quick-wins`, org) : null;
  const src = (s: string) => (s === "both" ? x("Rank tracker + Search Console", "متتبع الترتيب + Search Console") : s === "rank_tracker" ? x("Rank tracker (checked)", "متتبع الترتيب (فحص مباشر)") : x("Search Console (average)", "Search Console (متوسط)"));
  return (
    <section className="grid gap-4">
      <PageHeader title={x("Quick wins: page-2 keywords", "فرص سريعة: كلمات الصفحة الثانية")} sub={x("Keywords ranking in positions 11 to 20, closest to page 1 first.", "كلمات في المراكز 11 إلى 20، الأقرب للصفحة الأولى أولًا.")} />
      {!res?.ok ? <p role="alert" className="text-[var(--danger)]">{x("Quick wins could not be loaded.", "تعذر تحميل الفرص السريعة.")}</p> : res.data.items.length === 0 ? (
        <div className="card" data-testid="quick-wins-empty"><p>{res.data.sources.rankTracker || res.data.sources.searchConsole ? x("No keywords are on page 2 right now.", "لا كلمات في الصفحة الثانية حاليًا.") : x("No rank data yet. Track some keywords or connect Google Search Console to see keywords that are close to page 1.", "لا بيانات ترتيب بعد. تتبّع بعض الكلمات أو اربط Google Search Console لترى الكلمات القريبة من الصفحة الأولى.")}</p><div className="mt-3 flex gap-2"><Link className="btn" href={`${lp(locale)}/dashboard/keywords`}>{x("Track keywords", "تتبّع الكلمات")}</Link><Link className="btn btn-ghost" href={`${lp(locale)}/dashboard/setup`}>{x("Connect Google", "اربط Google")}</Link></div></div>
      ) : (
        <div className="card overflow-x-auto p-0" data-testid="quick-wins">
          <table className="w-full min-w-[40rem] text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{x("Keyword", "الكلمة")}</th><th className="p-3 text-start">{x("Position", "المركز")}</th><th className="p-3 text-start">{x("To reach page 1", "للوصول للصفحة 1")}</th><th className="p-3 text-start">{x("Ranking page", "الصفحة")}</th><th className="p-3 text-start">{x("Impressions", "ظهور")}</th><th className="p-3 text-start">{x("Source", "المصدر")}</th></tr></thead>
            <tbody>{res.data.items.map((r) => (
              <tr key={r.keyword} className="border-b border-[var(--border)] last:border-0"><td className="p-3 font-medium">{r.keyword}</td><td className="p-3">{r.position}</td><td className="p-3">{x(`+${r.gap} places`, `${r.gap}+ مراكز`)}</td><td className="max-w-[18rem] break-all p-3" dir="ltr">{r.url ?? "—"}</td><td className="p-3">{r.impressions === null ? "—" : r.impressions.toLocaleString(locale)}</td><td className="p-3 text-[var(--muted)]">{src(r.source)}</td></tr>))}</tbody>
          </table>
        </div>
      )}
      {res?.ok && <p className="text-xs text-[var(--muted)]">{x("Positions from the rank tracker are direct checks (observed). Search Console positions are averages over the period (connected). The gap is how many places to climb to reach position 10.", "مراكز متتبع الترتيب فحوص مباشرة (مرصودة). ومراكز Search Console متوسطات الفترة (متصلة). الفجوة هي عدد المراكز اللازم صعودها للوصول للمركز 10.")}</p>}
    </section>
  );
}
