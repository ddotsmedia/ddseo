import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { VolumeButton } from "./volume-button";

type R = {
  conversational: { rows: { query: string; impressions: number; clicks: number; page: string | null; reason: string }[] | null };
  aiVolume: { available: boolean; rows: { keyword: string; aiSearchVolume: number | null }[] | null };
};

export default async function PromptResearch({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const res = await apiGet<R>(`/api/projects/${project}/prompt-research`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const { conversational, aiVolume } = res.data;
  const n = (v: number) => v.toLocaleString(locale);
  return (
    <section className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold">{ar ? "أبحاث الأسئلة (Prompts)" : "Prompt research"}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{ar ? "ما يسأله الناس فعلًا بصيغة محادثة، لتختار منه أسئلة التتبع في الذكاء الاصطناعي." : "What people actually ask in conversational form, to pick the prompts you track in AI answers."}</p>
      </div>
      <div className="card">
        <h2 className="mb-1 font-medium">{ar ? "استعلامات بصيغة سؤال من Search Console" : "Question-style queries from Search Console"}</h2>
        <p className="mb-2 text-xs text-[var(--muted)]">{ar ? "بيانات مرصودة من موقعك. استعلام يبدأ بأداة سؤال أو طويل (6 كلمات فأكثر)." : "Observed on your site. A query that starts with a question word or runs 6+ words."}</p>
        {conversational.rows === null ? <p className="text-sm text-[var(--muted)]">{ar ? "لا بيانات بعد. اربط Search Console." : "No data yet. Connect Search Console."}</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-1 text-start">{ar ? "الاستعلام" : "Query"}</th><th className="py-1 text-start">{ar ? "ظهور" : "Impressions"}</th><th className="py-1 text-start">{ar ? "نقرات" : "Clicks"}</th></tr></thead>
            <tbody>{conversational.rows.map((r) => <tr key={r.query} className="border-b border-[var(--border)]"><td className="py-1.5">{r.query}</td><td>{n(r.impressions)}</td><td>{n(r.clicks)}</td></tr>)}</tbody></table></div>
        )}
      </div>
      <div className="card grid gap-3">
        <h2 className="font-medium">{ar ? "حجم البحث في الذكاء الاصطناعي (تقدير)" : "AI search volume (estimate)"}</h2>
        <p className="text-xs text-[var(--muted)]">{ar ? "تقدير من المزوّد وليس قياسًا من DDSEO. «—» تعني أنه لم يُبلغ عنه (وليس صفرًا)." : "A provider estimate, not measured by DDSEO. “—” means not reported (not zero)."}</p>
        <VolumeButton org={org} project={project} ar={ar} available={aiVolume.available} />
        {aiVolume.rows && <table className="w-full text-sm"><tbody>{aiVolume.rows.map((r) => <tr key={r.keyword} className="border-b border-[var(--border)]"><td className="py-1.5">{r.keyword}</td><td>{r.aiSearchVolume === null ? "—" : n(r.aiSearchVolume)}</td></tr>)}</tbody></table>}
      </div>
    </section>
  );
}
