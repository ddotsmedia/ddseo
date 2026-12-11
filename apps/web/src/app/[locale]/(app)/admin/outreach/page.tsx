import { setRequestLocale } from "next-intl/server";
import { PageTitle, tx } from "@/components/admin-server";
import { OutreachLinks } from "./outreach-links";

/** Personalised free AI check links for outreach (UTM tagged, rate limited). */
export default async function Outreach({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  return (
    <>
      <PageTitle sub={t("Each link opens the free AI check with the prospect's website already filled in. Nothing is stored about the prospect.", "كل رابط يفتح فحص الذكاء المجاني وقد مُلئ موقع العميل المحتمل. لا يُخزَّن شيء عنه.")}>{t("Outreach links", "روابط التواصل")}</PageTitle>
      <OutreachLinks locale={locale} />
    </>
  );
}
