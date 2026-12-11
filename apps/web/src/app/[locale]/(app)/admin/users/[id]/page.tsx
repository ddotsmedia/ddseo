import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { DetailTabs, PageTitle, Stat, tableLabels, tx } from "@/components/admin-server";
import { DataTable, PageAction, SendEmailForm } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

type U = { id: string; email: string; name: string | null; created_at: string; verified: boolean; two_factor: boolean; disabled_at: string | null; is_admin: boolean; lastSignIn: string | null; workspaces: { org_id: string; name: string; role: string }[]; sessions: Record<string, unknown>[]; licences: Record<string, unknown>[]; emails: Record<string, unknown>[]; projects: Record<string, unknown>[] };
type Tpl = { id: string; en: { subject: string; body: string }; ar: { subject: string; body: string } };

export default async function UserDetail({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale, id } = await params; const { tab: tabParam } = await searchParams; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const r = await apiGet<U>(`/api/admin/users/${id}`);
  if (!r.ok) return <p role="alert" className="card">{t("User not found.", "المستخدم غير موجود.")}</p>;
  const u = r.data;
  const tabs: [string, string][] = [["overview", t("Overview", "نظرة عامة")], ["licence", t("Licence", "الترخيص")], ["projects", t("Projects", "المشاريع")], ["activity", t("Activity", "النشاط")], ["emails", t("Emails", "البريد")]];
  const tab = tabs.some(([k]) => k === tabParam) ? tabParam! : "overview";
  const activity = tab === "activity" ? await apiGet<Record<string, unknown>[]>(`/api/admin/activity?target=${id}&email=${encodeURIComponent(u.email)}`) : null;
  const tpl = tab === "emails" ? await apiGet<Tpl[]>("/api/admin/user-email-templates") : null;
  return (
    <>
      <PageTitle sub={<Link className="underline" href={`${lp(locale)}/admin/users`}>← {t("All users", "كل المستخدمين")}</Link>}>{u.email}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Signed up", "التسجيل")} value={u.created_at.slice(0, 10)} />
        <Stat label={t("Last sign-in", "آخر دخول")} value={u.lastSignIn ? u.lastSignIn.slice(0, 16).replace("T", " ") : "—"} />
        <Stat label="2FA" value={u.two_factor ? t("On", "مفعّل") : t("Off", "متوقف")} tip={t("Two-factor sign-in. Required for admins.", "تسجيل الدخول بخطوتين. مطلوب للمسؤولين.")} />
        <Stat label={t("Status", "الحالة")} value={u.disabled_at ? t("Disabled", "معطّل") : u.verified ? t("Active, verified", "نشط وموثّق") : t("Active, unverified", "نشط وغير موثّق")} hint={u.is_admin ? t("Platform admin", "مسؤول المنصة") : undefined} />
      </div>
      <DetailTabs base={`${lp(locale)}/admin/users/${id}`} tabs={tabs} current={tab} label={t("User sections", "أقسام المستخدم")} />
      {tab === "overview" && <>
        <div className="flex flex-wrap gap-2">
          {u.disabled_at ? <PageAction label={t("Enable", "تفعيل")} path={`/api/admin/users/${id}/enable`} /> : <PageAction label={t("Disable", "تعطيل")} path={`/api/admin/users/${id}/disable`} confirm={t("This signs the user out and blocks them from signing in until you enable them again. Their data is kept.", "يسجّل هذا خروج المستخدم ويمنعه من الدخول حتى تعيد تفعيله. بياناته محفوظة.")} danger />}
          <PageAction label={t("Force password reset", "فرض إعادة تعيين كلمة المرور")} path={`/api/admin/users/${id}/force-reset`} confirm={t("This signs the user out everywhere and emails them a link to choose a new password.", "يسجّل هذا خروج المستخدم من كل مكان ويرسل له رابطاً لاختيار كلمة مرور جديدة.")} danger />
          {!u.verified && <PageAction label={t("Resend verification", "إعادة إرسال التوثيق")} path={`/api/admin/users/${id}/resend-verification`} />}
          <PageAction label={t("Revoke all sessions", "إنهاء كل الجلسات")} path={`/api/admin/users/${id}/revoke-sessions`} confirm={t("This signs the user out on every device. They can sign in again.", "يسجّل هذا خروج المستخدم من كل الأجهزة. يمكنه الدخول من جديد.")} danger />
          <Link className="btn btn-ghost" href={`${lp(locale)}/admin/users/${id}?tab=emails`}>{t("Send email", "إرسال بريد")}</Link>
        </div>
        <h2 className="mb-2 mt-6 font-medium">{t("Workspaces and roles", "المساحات والأدوار")}</h2>
        <DataTable labels={L} searchable={false} rows={u.workspaces} rowKey="org_id" cols={[{ key: "name", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{org_id}` }, { key: "role", label: t("Role", "الدور"), type: "badge" }]} />
        <h2 className="mb-2 mt-6 font-medium">{t("Recent sessions", "الجلسات الأخيرة")}</h2>
        <DataTable labels={L} searchable={false} rows={u.sessions} cols={[{ key: "created_at", label: t("Started", "البدء"), type: "datetime" }, { key: "expires_at", label: t("Expires", "الانتهاء"), type: "datetime" }, { key: "ip", label: "IP", type: "mono" }, { key: "agent", label: t("Browser", "المتصفح") }]} />
      </>}
      {tab === "licence" && <>
        <p className="mb-3 text-sm text-[var(--muted)]">{t("Free plan needs no licence. A licence key upgrades the workspace to Growth for 90 days.", "الخطة المجانية لا تحتاج ترخيصاً. مفتاح الترخيص يرقّي مساحة العمل إلى Growth لمدة 90 يوماً.")}</p>
        <DataTable labels={L} searchable={false} rows={u.licences} cols={[{ key: "key_hint", label: t("Key", "المفتاح"), type: "mono" }, { key: "status", label: t("Status", "الحالة"), type: "badge" }, { key: "org_name", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{redeemed_org}` }, { key: "redeemed_at", label: t("Redeemed", "التفعيل"), type: "date" }, { key: "expires_at", label: t("Expires", "الانتهاء"), type: "date" }]} />
      </>}
      {tab === "projects" && <DataTable labels={L} rows={u.projects} cols={[{ key: "domain", label: t("Site", "الموقع") }, { key: "name", label: t("Name", "الاسم") }, { key: "workspace", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{orgId}` }, { key: "last_crawl_status", label: t("Last crawl", "آخر زحف"), type: "badge" }, { key: "archived_at", label: t("Archived", "مؤرشف"), type: "date" }]} />}
      {tab === "activity" && (activity?.ok ? <DataTable labels={L} searchable={false} rows={activity.data} cols={[{ key: "at", label: t("When", "متى"), type: "datetime" }, { key: "action", label: t("Action", "الإجراء"), type: "badge" }, { key: "actor_email", label: t("By", "بواسطة") }, { key: "after", label: t("Details", "التفاصيل"), type: "json" }]} /> : <p role="alert" className="card">{t("Could not load activity.", "تعذر تحميل النشاط.")}</p>)}
      {tab === "emails" && <>
        {tpl?.ok && <SendEmailForm userId={id} templates={tpl.data} labels={{ template: t("Template", "القالب"), language: t("Language", "اللغة"), subject: t("Subject", "العنوان"), message: t("Message ({name} is replaced by the user's name)", "الرسالة ({name} يُستبدل باسم المستخدم)"), send: t("Send email", "إرسال البريد"), sent: t("Sent", "تم الإرسال"), names: { welcome: t("Welcome", "ترحيب"), followup: t("Follow-up", "متابعة"), expiring: t("Licence ending", "ترخيص ينتهي"), custom: t("Write my own", "اكتب رسالتي") } }} />}
        <h2 className="mb-2 mt-6 font-medium">{t("Emails sent to this user", "رسائل أُرسلت لهذا المستخدم")}</h2>
        <DataTable labels={L} searchable={false} rows={u.emails} cols={[{ key: "created_at", label: t("When", "متى"), type: "datetime" }, { key: "kind", label: t("Template", "القالب"), type: "badge" }, { key: "subject", label: t("Subject", "العنوان") }, { key: "status", label: t("Status", "الحالة"), type: "badge" }]} />
      </>}
    </>
  );
}
