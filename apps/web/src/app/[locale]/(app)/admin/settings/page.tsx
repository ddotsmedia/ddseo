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
  const flags: [string, string, string][] = [
    ["signup_open", t("Sign-up is open", "التسجيل مفتوح"), t("Turn off to stop new accounts (existing users are not affected).", "أوقفه لمنع الحسابات الجديدة (لا يتأثر المستخدمون الحاليون).")],
    ["free_tools_open", t("Free tools (instant check, audit, AI check) are open", "الأدوات المجانية (الفحص السريع، الفحص، فحص الذكاء) مفتوحة"), t("Turn off to pause the public checks, for example during abuse.", "أوقفه لإيقاف الفحوص العامة مؤقتاً، مثلاً عند إساءة الاستخدام.")],
    ["schedulers_on", t("Background schedulers run (reminders, retention, stale-crawl sweep)", "المجدولات تعمل (التذكيرات، الاحتفاظ، تنظيف الزحف العالق)"), t("Reminders, weekly digests and clean-ups run on timers. Turn off to save server load.", "التذكيرات والملخصات الأسبوعية والتنظيف تعمل بمؤقتات. أوقفه لتخفيف حمل الخادم.")],
    ["licence_requests_manual", t("Licence requests need manual approval", "طلبات التراخيص تحتاج موافقة يدوية"), t("On: confirmed requests wait on the Today page for you. Off: the key is sent at once.", "مفعّل: تنتظر الطلبات المؤكدة موافقتك في صفحة اليوم. متوقف: يُرسل المفتاح فوراً.")],
    ["whatsapp_alerts", t("WhatsApp alerts for customers enabled (needs the WhatsApp Cloud API key)", "تنبيهات واتساب للعملاء مفعّلة (تحتاج مفتاح واجهة واتساب)"), t("Lets customers receive alerts on WhatsApp. Needs the WhatsApp Cloud API keys on the server.", "يتيح للعملاء استلام التنبيهات عبر واتساب. يحتاج مفاتيح واجهة واتساب على الخادم.")],
    ["maintenance", t("Show the maintenance notice", "إظهار إشعار الصيانة"), t("Shows a banner on every page saying some features may be slow.", "يعرض شريطاً في كل صفحة بأن بعض الميزات قد تتأخر.")],
    ["notify_whatsapp", t("Also tell me on WhatsApp about new licence requests (uses the number below)", "أبلغني أيضاً عبر واتساب بطلبات التراخيص الجديدة (برقم الواتساب أدناه)"), t("Sends a short WhatsApp message to the number below. Needs the WhatsApp Cloud API keys; until then messages wait in the email log.", "يرسل رسالة واتساب قصيرة إلى الرقم أدناه. يحتاج مفاتيح واجهة واتساب؛ حتى ذلك تبقى الرسائل في سجل البريد.")],
  ];
  return (
    <>
      <PageTitle sub={t("Each change is written to the audit log.", "كل تغيير يُسجَّل في سجل التدقيق.")}>{t("Feature flags and settings", "المزايا والإعدادات")}</PageTitle>
      <div className="grid max-w-2xl gap-3">
        {flags.map(([k, l, tip]) => <SettingField key={k} k={k} label={l} tip={tip} value={v[k] === true} kind="bool" saved={saved} />)}
        <h2 className="mt-3 font-medium">{t("Announcement banner", "شريط الإعلان")}</h2>
        <SettingField k="banner_en" label={t("English text (empty = no banner)", "النص بالإنجليزية (فارغ = بدون شريط)")} value={String(v.banner_en ?? "")} kind="text" saved={saved} tip={t("Shown at the top of every page. Leave empty for no banner.", "يظهر أعلى كل صفحة. اتركه فارغاً لعدم عرض شريط.")} />
        <SettingField k="banner_ar" label={t("Arabic text", "النص بالعربية")} value={String(v.banner_ar ?? "")} kind="text" saved={saved} tip={t("The same notice for Arabic visitors.", "الإشعار نفسه للزوار بالعربية.")} />
        <SettingField k="whatsapp_number" label={t("WhatsApp number for click-to-chat (digits, optional +)", "رقم واتساب للمحادثة المباشرة (أرقام، + اختياري)")} value={String(v.whatsapp_number ?? "")} kind="text" saved={saved} tip={t("Visitors tap the WhatsApp button on the public site to chat with this number.", "يضغط الزوار زر واتساب في الموقع العام للمحادثة مع هذا الرقم.")} />
        <h2 className="mt-3 font-medium">{t("Alerts to me", "تنبيهات لي")}</h2>
        <SettingField k="notify_email" label={t("Email me about new licence requests and failures (empty = off)", "راسلني عن طلبات التراخيص الجديدة والأعطال (فارغ = متوقف)")} value={String(v.notify_email ?? "")} kind="text" saved={saved} tip={t("One email address. You get a short message when someone requests a licence.", "عنوان بريد واحد. تصلك رسالة قصيرة عند طلب ترخيص جديد.")} />
      </div>
    </>
  );
}
