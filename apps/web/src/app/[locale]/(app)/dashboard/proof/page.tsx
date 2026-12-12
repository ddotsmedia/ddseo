import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";

type B = { count: number; urls: string[] };
type R = { run: { finishedAt: string | null } | null; pages: number | null; buckets: { data: B; examples: B; authors: B; dated: B } | null };

export default async function Proof({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const res = await apiGet<R>(`/api/projects/${project}/proof-inventory`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const r = res.data;
  const T: [keyof NonNullable<R["buckets"]>, string, string, string, string][] = [
    ["data", "Data and tables", "بيانات وجداول", "Pages with a real HTML table (original data, comparisons).", "صفحات فيها جدول HTML حقيقي (بيانات أصلية ومقارنات)."],
    ["examples", "Examples and case studies", "أمثلة ودراسات حالة", "Pages under case-study, portfolio, testimonial, reviews or projects paths.", "صفحات ضمن مسارات دراسات الحالة أو الأعمال أو الشهادات أو المراجعات أو المشاريع."],
    ["authors", "Named authors", "مؤلفون معروفون", "Pages that name an author in the markup.", "صفحات تذكر المؤلف في الشيفرة."],
    ["dated", "Dated content", "محتوى مؤرَّخ", "Pages that carry a machine-readable date.", "صفحات تحمل تاريخًا مقروءًا آليًا."],
  ];
  return (
    <section className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{ar ? "ما الدليل الذي نعرضه؟" : "What proof do we show?"}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{ar ? "جرد للقيمة الأصلية في صفحاتك من آخر زحف. لا درجة إجمالية؛ كل رقم يرتبط بالصفحات التي يستند إليها." : "An inventory of original value on your pages from the last crawl. No combined score; every number lists the pages behind it."}</p>
      </div>
      {r.buckets === null ? <p className="text-sm text-[var(--muted)]">{ar ? "لا زحف مكتمل بعد. شغّل زحفًا من النظرة العامة." : "No completed crawl yet. Run a crawl from the Overview."}</p> : T.map(([k, en, arT, enH, arH]) => (
        <div key={k} className="card">
          <h2 className="font-medium">{ar ? arT : en}: {r.buckets![k].count} / {r.pages}</h2>
          <p className="mb-2 text-xs text-[var(--muted)]">{ar ? arH : enH}</p>
          {r.buckets![k].count === 0 ? <p className="text-sm">{ar ? "لا شيء بعد. هذه فرصة." : "None yet. That is an opportunity."}</p> : <ul className="grid gap-0.5 text-sm">{r.buckets![k].urls.map((u) => <li key={u} className="break-all">{u}</li>)}</ul>}
        </div>
      ))}
    </section>
  );
}
