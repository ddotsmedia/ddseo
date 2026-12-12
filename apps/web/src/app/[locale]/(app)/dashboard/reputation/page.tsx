import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ApiForm } from "@/components/api-form";

type Rep = { mentionSentiment: { recent: number; earlier: number; recentShare: number | null; baselineShare: number | null; alert: boolean }; reviews: { platforms: { platform: string; rating: number | null; count: number | null; ratingChange: number | null }[] } | null; brandAccuracy: { flags: number; answersChecked: number } | null };
type Men = { available: boolean; mentions: { total: number; unlinked: number; linkStatusUnknown: number; sentiment: Record<string, number>; items: { url: string; domain: string; sentiment: string | null; linked: boolean | null }[] } | null };

export default async function Reputation({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [rep, men] = await Promise.all([apiGet<Rep>(`/api/projects/${project}/reputation`, org), apiGet<Men>(`/api/projects/${project}/mentions`, org)]);
  if (!rep.ok || !men.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const r = rep.data, m = men.data;
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{T("Reputation", "السمعة")}</h1>
      {r.mentionSentiment.alert && <p role="alert" className="rounded border border-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 text-sm text-[var(--danger)]">{T(`Negative mentions are ${pct(r.mentionSentiment.recentShare)} of the last 30 days, up from your own ${pct(r.mentionSentiment.baselineShare)} before. Estimated from provider sentiment.`, `الإشارات السلبية ${pct(r.mentionSentiment.recentShare)} في آخر 30 يومًا، مقابل ${pct(r.mentionSentiment.baselineShare)} سابقًا لديك. تقدير من نموذج المزوّد.`)}</p>}
      <div className="card"><h2 className="mb-1 font-medium">{T("Brand mentions (estimate)", "إشارات العلامة (تقدير)")}</h2>
        <ApiForm org={org} project={project} path="/api/projects/{project}/mentions/refresh" fields={[]} button={T("Find mentions", "ابحث عن الإشارات")} ok={T("Updated.", "تم التحديث.")} disabledReason={m.available ? undefined : T("Not set up yet: needs a DataForSEO account.", "غير مفعّل بعد: يحتاج حساب DataForSEO.")} />
        {m.mentions === null ? <p className="mt-2 text-sm text-[var(--muted)]">{T("No data yet.", "لا بيانات بعد.")}</p> : <div className="mt-2 text-sm"><p>{m.mentions.total} {T("pages mention you", "صفحة تذكرك")} · {T("without a link", "بلا رابط")}: <b>{m.mentions.unlinked}</b> · {T("link status unknown", "حالة الرابط غير معروفة")}: {m.mentions.linkStatusUnknown} · {Object.entries(m.mentions.sentiment).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
          <ul className="mt-2 grid gap-0.5">{m.mentions.items.slice(0, 30).map((i) => <li key={i.url} className="break-all">{i.url} <span className="text-xs text-[var(--muted)]">{i.sentiment ?? T("sentiment unknown", "المشاعر غير معروفة")}</span></li>)}</ul></div>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("Reviews", "المراجعات")}</h2>
        {r.reviews === null ? <p className="text-sm text-[var(--muted)]">{T("No review data yet (connect Local SEO).", "لا بيانات مراجعات بعد (اربط السيو المحلي).")}</p> : <ul className="text-sm">{r.reviews.platforms.map((p) => <li key={p.platform}>{p.platform}: {p.rating ?? "—"} ★ ({p.count ?? "—"}) {p.ratingChange !== null ? `· ${p.ratingChange > 0 ? "+" : ""}${p.ratingChange}` : ""}</li>)}</ul>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("AI brand accuracy", "دقة وصف الذكاء الاصطناعي")}</h2>
        {r.brandAccuracy === null ? <p className="text-sm text-[var(--muted)]">{T("Save your brand facts first.", "احفظ حقائق علامتك أولًا.")}</p> : <p className="text-sm">{r.brandAccuracy.flags} {T("claims in", "ادعاءات في")} {r.brandAccuracy.answersChecked} {T("recent AI answers contradict your confirmed facts.", "إجابات حديثة تخالف حقائقك المؤكدة.")}</p>}</div>
    </section>
  );
}
