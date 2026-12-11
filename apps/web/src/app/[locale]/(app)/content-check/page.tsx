import { setRequestLocale } from "next-intl/server";
import { resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { ContentChecker } from "@/components/p2-tools";

export default async function ContentCheck({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{x("No workspace yet.", "لا توجد مساحة عمل بعد.")}</p>;
  return (
    <section className="grid max-w-3xl gap-4">
      <PageHeader title={x("Content checker", "فاحص المحتوى")} sub={x("Paste a draft or a page address and get a checklist for AI answers and search. No score.", "الصق مسودة أو عنوان صفحة واحصل على قائمة تحقق لإجابات الذكاء الاصطناعي والبحث. بلا درجة.")} />
      <ContentChecker org={org} locale={locale} />
    </section>
  );
}
