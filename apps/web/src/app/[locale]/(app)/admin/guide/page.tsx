import { setRequestLocale } from "next-intl/server";
import { PageTitle, tx } from "@/components/admin-server";

/** Short admin guide: what each section is for and the three things to do every day. */
export default async function AdminGuide({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const steps: [string, string][] = [
    [t("1. Open Today", "1. افتح صفحة اليوم"), t("The inbox shows licence requests to approve, crawls that failed, licences ending soon and new sign-ups. Press the button on a row. Approvals and emails wait 10 seconds so you can press Undo.", "يعرض الصندوق طلبات التراخيص للموافقة وعمليات الزحف الفاشلة والتراخيص التي تنتهي قريباً والتسجيلات الجديدة. اضغط الزر في الصف. تنتظر الموافقات والرسائل 10 ثوانٍ لتتمكن من التراجع.")],
    [t("2. Search anything", "2. ابحث عن أي شيء"), t("Press Ctrl+K (Cmd+K on Mac). Type an email, a site, a workspace name or the last 4 characters of a licence key. Pick a result, or press a quick action such as Approve or Extend.", "اضغط Ctrl+K (أو Cmd+K على ماك). اكتب بريداً أو موقعاً أو اسم مساحة أو آخر 4 خانات من مفتاح ترخيص. اختر نتيجة أو اضغط إجراءً سريعاً مثل الموافقة أو التمديد.")],
    [t("3. Work on many rows", "3. اعمل على عدة صفوف"), t("Tick the boxes in a table, then use the bar that appears: approve many requests, extend many licences, resend failed emails. Save a search you use often with Save this search.", "حدد المربعات في الجدول ثم استخدم الشريط الذي يظهر: وافق على عدة طلبات أو مدّد عدة تراخيص أو أعد إرسال الرسائل الفاشلة. احفظ البحث الذي تستخدمه كثيراً بزر حفظ هذا البحث.")],
    [t("The bell", "الجرس"), t("The bell counts what is new since you last marked everything as read. It never changes data.", "يعدّ الجرس ما هو جديد منذ آخر مرة حددت فيها كل شيء كمقروء. لا يغيّر أي بيانات.")],
    [t("Users and workspaces", "المستخدمون والمساحات"), t("Each person and each workspace has one page with tabs: Overview, Licence, Projects, Activity and Emails. From a user page you can send a ready-made email in English or Arabic.", "لكل شخص ولكل مساحة صفحة واحدة بتبويبات: نظرة عامة والترخيص والمشاريع والنشاط والبريد. من صفحة المستخدم يمكنك إرسال رسالة جاهزة بالإنجليزية أو العربية.")],
    [t("Free plan and licences", "الخطة المجانية والتراخيص"), t("Everyone starts on the free plan: 1 project, 100 audited pages a month, 10 keywords, 10 AI prompts. A licence key upgrades the workspace to Growth for 90 days. Nobody is locked out without a key.", "يبدأ الجميع بالخطة المجانية: مشروع واحد و100 صفحة فحص شهرياً و10 كلمات و10 أسئلة ذكاء. مفتاح الترخيص يرقّي المساحة إلى Growth لمدة 90 يوماً. لا أحد محجوب بدون مفتاح.")],
    [t("Settings and alerts", "الإعدادات والتنبيهات"), t("Hover the ⓘ next to any setting for one sentence of help. Add your email in Settings to be told about new licence requests.", "مرّر على ⓘ بجانب أي إعداد لجملة مساعدة. أضف بريدك في الإعدادات ليصلك تنبيه بطلبات التراخيص الجديدة.")],
    [t("Only destructive actions ask first", "الإجراءات الهدّامة فقط تسأل أولاً"), t("Disable, suspend, force reset and revoke show a plain explanation and a confirm button. Everything else just happens, and every change is recorded in the Audit log.", "التعطيل والإيقاف وفرض إعادة التعيين وإنهاء الجلسات تعرض شرحاً بسيطاً وزر تأكيد. كل ما عدا ذلك يحدث مباشرة، وكل تغيير مسجّل في سجل التدقيق.")],
  ];
  return (
    <>
      <PageTitle sub={t("A two-minute tour of the admin panel.", "جولة من دقيقتين في لوحة الإدارة.")}>{t("Admin guide", "دليل الإدارة")}</PageTitle>
      <ol className="grid max-w-3xl gap-3">{steps.map(([h, p]) => <li key={h} className="card"><h2 className="font-medium">{h}</h2><p className="mt-1 text-sm text-[var(--muted)]">{p}</p></li>)}</ol>
    </>
  );
}
