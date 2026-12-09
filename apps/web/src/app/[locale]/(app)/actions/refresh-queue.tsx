import { apiGet } from "@/lib/api";
import { t2 } from "@/lib/public-content";

type Item = { reason: string; target: string; why: string; priority: number };
const REASON: Record<string, { en: string; ar: string }> = { content_decay: { en: "Content decay", ar: "تراجع المحتوى" }, rank_loss: { en: "Rank loss", ar: "فقدان ترتيب" }, outdated_claim: { en: "Outdated claim", ar: "معلومة قديمة" } };

/** Candidates to refresh, from stored observations. Not actions yet: a person decides. */
export async function RefreshQueue({ org, project, locale }: { org: string; project: string; locale: string }) {
  const r = await apiGet<{ count: number; items: Item[]; note: string }>(`/api/projects/${project}/refresh-queue`, org);
  if (!r.ok) return null;
  return (
    <div className="mt-8">
      <h2 className="text-lg font-semibold">{t2({ en: "Refresh queue", ar: "قائمة التحديث" }, locale)}</h2>
      <p className="text-sm text-[var(--muted)]">{t2({ en: "Pages and claims worth revisiting, from your stored data. Candidates, not verdicts.", ar: "صفحات ومعلومات تستحق المراجعة من بياناتك المخزنة. مرشّحات وليست أحكامًا." }, locale)}</p>
      {r.data.count === 0 ? <p className="card mt-3 text-[var(--muted)]">{t2({ en: "Nothing to refresh yet. This fills in as ranks, Search Console and AI answers are collected.", ar: "لا شيء للتحديث بعد. تمتلئ القائمة مع جمع الترتيب وبيانات Search Console وإجابات الذكاء." }, locale)}</p>
        : <ul className="mt-3 grid gap-2">{r.data.items.slice(0, 20).map((i, n) => (
          <li key={n} className="card p-3 text-sm"><span className="font-medium">{t2(REASON[i.reason] ?? { en: i.reason, ar: i.reason }, locale)}</span> · <span className="break-all">{i.target}</span><div className="text-[var(--muted)]">{i.why}</div></li>))}</ul>}
    </div>
  );
}
