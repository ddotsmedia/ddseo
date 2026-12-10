import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tx } from "@/components/admin-server";
import { SettingField } from "@/components/admin-ui";

export default async function AdminSettings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale), saved = t("Saved.", "تم الحفظ.");
  const r = await apiGet<{ values: Record<string, boolean | string> }>("/api/admin/settings");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load settings.", "تعذر تحميل الإعدادات.")}</p>;
  const v = r.data.values;
  const flags: [string, string][] = [
    ["signup_open", t("Sign-up is open", "التسجيل مفتوح")], ["free_tools_open", t("Free tools (audit, AI check) are open", "الأدوات المجانية (الفحص، فحص الذكاء) مفتوحة")], ["schedulers_on", t("Background schedulers run (reminders, retention, stale-crawl sweep)", "المجدولات تعمل (التذكيرات، الاحتفاظ، تنظيف الزحف العالق)")],
    ["licence_requests_manual", t("Licence requests need manual approval", "طلبات التراخيص تحتاج موافقة يدوية")], ["whatsapp_alerts", t("WhatsApp alerts enabled (needs the WhatsApp Cloud API key)", "تنبيهات واتساب مفعّلة (تحتاج مفتاح واجهة واتساب)")], ["maintenance", t("Show the maintenance notice", "إظهار إشعار الصيانة")],
  ];
  return (
    <>
      <PageTitle sub={t("Each change is written to the audit log.", "كل تغيير يُسجَّل في سجل التدقيق.")}>{t("Feature flags and settings", "المزايا والإعدادات")}</PageTitle>
      <div className="grid max-w-2xl gap-3">
        {flags.map(([k, l]) => <SettingField key={k} k={k} label={l} value={v[k] === true} kind="bool" saved={saved} />)}
        <h2 className="mt-3 font-medium">{t("Announcement banner", "شريط الإعلان")}</h2>
        <SettingField k="banner_en" label={t("English text (empty = no banner)", "النص بالإنجليزية (فارغ = بدون شريط)")} value={String(v.banner_en ?? "")} kind="text" saved={saved} />
        <SettingField k="banner_ar" label={t("Arabic text", "النص بالعربية")} value={String(v.banner_ar ?? "")} kind="text" saved={saved} />
        <SettingField k="whatsapp_number" label={t("WhatsApp number for click-to-chat (digits, optional +)", "رقم واتساب للمحادثة المباشرة (أرقام، + اختياري)")} value={String(v.whatsapp_number ?? "")} kind="text" saved={saved} />
      </div>
    </>
  );
}
