import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ApiForm } from "@/components/api-form";
import { PageSub } from "@/components/page-sub";

type Cell = { id: string; row: number; col: number; lat: number; lng: number; state: "measured" | "unknown" | "pending"; rank: number | null };
type Grid = { runId: string; keyword: string; size: number; spacingKm: number; businessName: string; observedAt: string; summary: { points: number; measured: number; top3Share: number | null; top10Share: number | null; notFoundShare: number | null; avgRank: number | null }; cells: Cell[] };
type Local = {
  reviewsAvailable: boolean;
  listing: { current: { name: string | null; phone: string | null; address: string | null; website: string | null; categories: string[]; hours: string | null }; changes: { changed: { field: string; from: string | null; to: string | null }[]; categoriesAdded: string[]; categoriesRemoved: string[] } | null; consistency: { checks: { field: string; ok: boolean; listing: string | null; fact: string }[]; mismatches: string[] } | null } | null;
  reviews: { platform: string; rating: number | null; count: number | null; ratingChange: number | null; countChange: number | null }[] | null;
  grids: Grid[] | null;
};

export default async function LocalPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<Local>(`/api/projects/${project}/local`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const l = res.data;
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  const color = (c: Cell) => c.state !== "measured" ? "bg-[var(--border)] text-[var(--muted)]" : c.rank === null ? "bg-[var(--danger-bg)] text-[var(--danger)]" : c.rank <= 3 ? "bg-[var(--accent-tint)] text-[var(--accent)]" : c.rank <= 10 ? "bg-[var(--warn-bg)] text-[var(--warn)]" : "bg-[var(--danger-bg)] text-[var(--danger)]";
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{T("Local SEO", "السيو المحلي")}</h1><PageSub k="local" />
      <div className="card grid gap-3"><h2 className="font-medium">{T("Google Business Profile", "ملف النشاط على Google")}</h2>
        <p className="text-xs text-[var(--muted)]">{T("Needs a Google connection with Business Profile access, and Google's approval of API access for this app. Name, phone, address, website, categories and hours are compared with your confirmed brand facts.", "يحتاج اتصال Google بصلاحية ملف النشاط وموافقة Google على وصول API لهذا التطبيق. تُقارن البيانات مع حقائق علامتك المؤكدة.")}</p>
        <ApiForm org={org} project={project} path="/api/projects/{project}/local/gbp-sync" fields={[{ name: "accountId", label: T("Business Profile account number", "رقم حساب ملف النشاط"), required: true }]} button={T("Sync listing", "زامن القائمة")} ok={T("Queued. Refresh in a minute.", "في الطابور. حدّث بعد دقيقة.")} />
        {l.listing === null ? <p className="text-sm text-[var(--muted)]">{T("No listing data yet.", "لا بيانات قائمة بعد.")}</p> : (<div className="text-sm">
          <p><b>{l.listing.current.name ?? "—"}</b> · {l.listing.current.phone ?? "—"} · {l.listing.current.address ?? "—"}</p>
          <p className="text-[var(--muted)]">{l.listing.current.categories.join(", ") || "—"} · {l.listing.current.hours ?? T("hours not set", "الساعات غير محددة")}</p>
          {l.listing.consistency && (l.listing.consistency.mismatches.length ? <p role="alert" className="mt-1 text-[var(--danger)]">{T("Differs from your brand facts", "يختلف عن حقائق علامتك")}: {l.listing.consistency.checks.filter((c) => !c.ok).map((c) => `${c.field} (${c.listing ?? "—"} ≠ ${c.fact})`).join("; ")}</p> : <p className="mt-1">{T("Matches your brand facts.", "يطابق حقائق علامتك.")}</p>)}
          {l.listing.changes && (l.listing.changes.changed.length + l.listing.changes.categoriesAdded.length + l.listing.changes.categoriesRemoved.length > 0) && <p className="mt-1">{T("Changed since the last check", "تغيّر منذ آخر فحص")}: {[...l.listing.changes.changed.map((c) => `${c.field}: ${c.from ?? "—"} → ${c.to ?? "—"}`), ...l.listing.changes.categoriesAdded.map((c) => `+ ${c}`), ...l.listing.changes.categoriesRemoved.map((c) => `− ${c}`)].join("; ")}</p>}</div>)}</div>
      <div className="card grid gap-3"><h2 className="font-medium">{T("Reviews and ratings", "المراجعات والتقييمات")}</h2>
        <ApiForm org={org} project={project} path="/api/projects/{project}/local/reviews/refresh" fields={[{ name: "googleKeyword", label: T("Business name and city (for the Google listing)", "اسم النشاط والمدينة (لقائمة Google)") }, { name: "trustpilotDomain", label: T("Domain (for Trustpilot)", "النطاق (لـ Trustpilot)") }]} button={T("Refresh ratings", "حدّث التقييمات")} ok={T("Done.", "تم.")} disabledReason={l.reviewsAvailable ? undefined : T("Not set up yet: needs a DataForSEO account.", "غير مفعّل بعد: يحتاج حساب DataForSEO.")} />
        {l.reviews === null ? <p className="text-sm text-[var(--muted)]">{T("No data yet.", "لا بيانات بعد.")}</p> : <ul className="text-sm">{l.reviews.map((r, i) => <li key={`${r.platform}-${i}`}>{r.platform}: {r.rating ?? "—"} ★ ({r.count ?? "—"} {T("reviews", "مراجعة")}) {r.ratingChange !== null ? `· ${r.ratingChange > 0 ? "+" : ""}${r.ratingChange}` : ""} {r.countChange !== null ? `· ${r.countChange > 0 ? "+" : ""}${r.countChange} ${T("new", "جديد")}` : ""}</li>)}</ul>}</div>
      <div className="card grid gap-3"><h2 className="font-medium">{T("Local ranking grid", "شبكة الترتيب المحلي")}</h2>
        <p className="text-xs text-[var(--muted)]">{T("Checks where your business appears in Google Maps from a grid of points around a centre. The same inputs always give the same points, so you can repeat it and compare. Grey = not measured (not “not found”). Needs DataForSEO and a provider budget.", "يفحص ظهور نشاطك في خرائط Google من شبكة نقاط حول مركز. المدخلات نفسها تعطي النقاط نفسها فيمكنك التكرار والمقارنة. الرمادي = غير مقاس (وليس «غير موجود»). يحتاج DataForSEO وميزانية.")}</p>
        <ApiForm org={org} project={project} path="/api/projects/{project}/local/grids" fields={[{ name: "keyword", label: T("Search (for example: dentist)", "البحث (مثل: طبيب أسنان)"), required: true }, { name: "lat", label: T("Centre latitude", "خط العرض للمركز"), type: "number", required: true }, { name: "lng", label: T("Centre longitude", "خط الطول للمركز"), type: "number", required: true }, { name: "size", label: T("Grid size (3, 5 or 7)", "حجم الشبكة (3 أو 5 أو 7)"), type: "number", placeholder: "5" }, { name: "spacingKm", label: T("Spacing in km", "التباعد بالكيلومتر"), type: "number", placeholder: "2" }]} button={T("Run grid", "شغّل الشبكة")} ok={T("Queued. Refresh in a few minutes.", "في الطابور. حدّث بعد دقائق.")} />
        {l.grids === null ? <p className="text-sm text-[var(--muted)]">{T("No grids yet.", "لا شبكات بعد.")}</p> : l.grids.map((g, gi) => (
          <div key={`${g.runId}-${gi}`} className="text-sm"><h3 className="font-medium">{g.keyword} · {g.size}×{g.size} · {g.spacingKm} km</h3>
            <p className="text-[var(--muted)]">{T("Top 3", "أعلى 3")}: {pct(g.summary.top3Share)} · {T("top 10", "أعلى 10")}: {pct(g.summary.top10Share)} · {T("not found", "غير موجود")}: {pct(g.summary.notFoundShare)} · {T("average rank", "متوسط المركز")}: {g.summary.avgRank ?? "—"} · {g.summary.measured}/{g.summary.points} {T("points measured", "نقطة مقاسة")}</p>
            <div className="mt-2 inline-grid gap-1" style={{ gridTemplateColumns: `repeat(${g.size}, minmax(2.5rem, 1fr))` }} dir="ltr">{g.cells.map((c, ci) => <div key={`${c.id}-${ci}`} title={`${c.lat}, ${c.lng}`} className={`rounded px-2 py-2 text-center text-xs font-medium ${color(c)}`}>{c.state === "measured" ? (c.rank ?? "×") : "·"}</div>)}</div></div>))}</div>
    </section>
  );
}
