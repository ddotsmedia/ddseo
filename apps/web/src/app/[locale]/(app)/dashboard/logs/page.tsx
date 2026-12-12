import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { LogUpload } from "./log-upload";

type L = { bots: { bot: string; status: string; hits: number; days: number }[] | null; crawlBudget: { verifiedGooglebotHits: number; parameterUrlShare: number | null; errorShare: number; notInCrawlShare: number | null } | null };
export default async function Logs({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const res = await apiGet<L>(`/api/projects/${project}/logs`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  const label: Record<string, string> = { verified: T("verified", "موثَّق"), claimed_failed_verification: T("claimed, failed verification", "مُدَّعى وفشل التحقق"), claimed_by_user_agent: T("claimed by user agent (not verifiable)", "مُدَّعى من وكيل المستخدم (لا يمكن التحقق)") };
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{T("Bot traffic from your access logs", "زيارات الزواحف من سجلات الخادم")}</h1>
      <div className="card grid gap-2"><p className="text-xs text-[var(--muted)]">{T("Paste or upload a web-server access log (combined format). Googlebot and Bingbot are verified by DNS; AI crawlers can only be counted by user agent. IP addresses are dropped after checking and never stored.", "الصق أو ارفع سجل وصول الخادم (الصيغة المدمجة). يُتحقق من Googlebot وBingbot عبر DNS؛ وزواحف الذكاء الاصطناعي تُحسب بوكيل المستخدم فقط. تُحذف عناوين IP بعد الفحص ولا تُخزَّن.")}</p>
        <LogUpload org={org} project={project} ar={ar} /></div>
      {res.data.bots === null ? <p className="text-sm text-[var(--muted)]">{T("No logs uploaded yet.", "لم تُرفع سجلات بعد.")}</p> : (<>
        <div className="card"><table className="w-full text-sm"><tbody>{res.data.bots.map((b) => <tr key={b.bot + b.status} className="border-b border-[var(--border)]"><td className="py-1.5">{b.bot}</td><td>{label[b.status] ?? b.status}</td><td>{b.hits.toLocaleString(locale)} {T("hits", "زيارة")}</td><td>{b.days} {T("days", "يوم")}</td></tr>)}</tbody></table></div>
        {res.data.crawlBudget && <div className="card text-sm"><h2 className="mb-1 font-medium">{T("Where Googlebot spends its visits", "أين يقضي Googlebot زياراته")}</h2><p>{T("Parameter URLs", "روابط بمعاملات")}: {pct(res.data.crawlBudget.parameterUrlShare)} · {T("error responses", "ردود خطأ")}: {pct(res.data.crawlBudget.errorShare)} · {T("pages your crawl did not find", "صفحات لم يجدها زحفك")}: {pct(res.data.crawlBudget.notInCrawlShare)}</p></div>}
      </>)}
    </section>
  );
}
