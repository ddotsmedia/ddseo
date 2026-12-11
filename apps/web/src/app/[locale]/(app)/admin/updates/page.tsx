import { setRequestLocale } from "next-intl/server";
import { PageTitle, tx } from "@/components/admin-server";
import { apiGet } from "@/lib/api";
import { UpdatesEditor } from "./updates-editor";

/** Curated Google core/spam update dates shown as markers on customers' charts. Owner-editable. */
export default async function Updates({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const res = await apiGet<{ id: string; starts_on: string; name: string; kind: string; url: string | null; notes: string | null }[]>("/api/admin/search-updates");
  return (
    <>
      <PageTitle sub={t("Customers see these dates as markers on their search-click chart. Keep the list current from the Google Search Status Dashboard.", "يرى العملاء هذه التواريخ كعلامات على مخطط نقرات البحث. أبقِ القائمة محدّثة من لوحة حالة بحث جوجل.")}>{t("Google updates", "تحديثات جوجل")}</PageTitle>
      {res.ok ? <UpdatesEditor locale={locale} items={res.data} /> : <p role="alert" className="card">{t("Could not load the list.", "تعذر تحميل القائمة.")}</p>}
    </>
  );
}
