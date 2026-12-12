import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { t2 } from "@/lib/public-content";
import { EntityCheck, FactsForm, Publisher, Templates } from "./brand-forms";

export default async function Brand({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{t2({ en: "Create a project first.", ar: "أنشئ مشروعًا أولًا." }, locale)}</p>;
  const f = await apiGet<{ facts: Record<string, any> | null }>(`/api/projects/${project}/brand-facts`, org);
  return (
    <section className="grid gap-6">
      <h1 className="text-2xl font-semibold">{t2({ en: "Brand facts", ar: "حقائق العلامة" }, locale)}</h1>
      <p className="text-sm text-[var(--muted)]">{t2({ en: "Facts you confirm here are used to check what AI answers say about you, and to draft JSON-LD and llms.txt. Nothing is published automatically.", ar: "الحقائق التي تؤكدها هنا تُستخدم لفحص ما تقوله إجابات الذكاء عنك ولصياغة JSON-LD وllms.txt. لا يُنشر شيء تلقائيًا." }, locale)}</p>
      {!f.ok ? <p role="alert" className="text-[var(--danger)]">{t2({ en: "Could not load brand facts. Try again shortly.", ar: "تعذّر تحميل الحقائق. حاول لاحقًا." }, locale)}</p> : <FactsForm org={org} project={project} facts={f.data.facts} locale={locale} />}
      <Publisher org={org} project={project} locale={locale} />
      <EntityCheck org={org} project={project} locale={locale} />
      <Templates org={org} locale={locale} />
    </section>
  );
}
