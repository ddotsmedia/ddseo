import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { PageTitle, Stat, tableLabels, tx } from "@/components/admin-server";
import { DataTable, PageAction } from "@/components/admin-ui";

type U = { id: string; email: string; name: string | null; created_at: string; verified: boolean; two_factor: boolean; disabled_at: string | null; is_admin: boolean; lastSignIn: string | null; workspaces: { org_id: string; name: string; role: string }[]; sessions: Record<string, unknown>[] };

export default async function UserDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<U>(`/api/admin/users/${id}`);
  if (!r.ok) return <p role="alert" className="card">{t("User not found.", "المستخدم غير موجود.")}</p>;
  const u = r.data;
  return (
    <>
      <PageTitle sub={<Link className="underline" href={`/${locale}/admin/users`}>← {t("All users", "كل المستخدمين")}</Link>}>{u.email}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Signed up", "التسجيل")} value={u.created_at.slice(0, 10)} />
        <Stat label={t("Last sign-in", "آخر دخول")} value={u.lastSignIn ? u.lastSignIn.slice(0, 16).replace("T", " ") : "—"} />
        <Stat label="2FA" value={u.two_factor ? t("On", "مفعّل") : t("Off", "متوقف")} />
        <Stat label={t("Status", "الحالة")} value={u.disabled_at ? t("Disabled", "معطّل") : u.verified ? t("Active, verified", "نشط وموثّق") : t("Active, unverified", "نشط وغير موثّق")} hint={u.is_admin ? t("Platform admin", "مسؤول المنصة") : undefined} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {u.disabled_at ? <PageAction label={t("Enable", "تفعيل")} path={`/api/admin/users/${id}/enable`} /> : <PageAction label={t("Disable", "تعطيل")} path={`/api/admin/users/${id}/disable`} confirm={t("Disable this user and sign them out?", "تعطيل هذا المستخدم وتسجيل خروجه؟")} danger />}
        <PageAction label={t("Force password reset", "فرض إعادة تعيين كلمة المرور")} path={`/api/admin/users/${id}/force-reset`} confirm={t("Sign the user out and email a reset link?", "تسجيل خروج المستخدم وإرسال رابط إعادة التعيين؟")} />
        {!u.verified && <PageAction label={t("Resend verification", "إعادة إرسال التوثيق")} path={`/api/admin/users/${id}/resend-verification`} />}
        <PageAction label={t("Revoke all sessions", "إنهاء كل الجلسات")} path={`/api/admin/users/${id}/revoke-sessions`} confirm={t("Sign this user out everywhere?", "تسجيل خروج المستخدم من كل مكان؟")} />
      </div>
      <h2 className="mb-2 mt-6 font-medium">{t("Workspaces and roles", "المساحات والأدوار")}</h2>
      <DataTable labels={tableLabels(locale)} searchable={false} rows={u.workspaces} cols={[{ key: "name", label: t("Workspace", "مساحة العمل"), href: `/${locale}/admin/workspaces/{org_id}` }, { key: "role", label: t("Role", "الدور"), type: "badge" }]} />
      <h2 className="mb-2 mt-6 font-medium">{t("Recent sessions", "الجلسات الأخيرة")}</h2>
      <DataTable labels={tableLabels(locale)} searchable={false} rows={u.sessions} cols={[{ key: "created_at", label: t("Started", "البدء"), type: "datetime" }, { key: "expires_at", label: t("Expires", "الانتهاء"), type: "datetime" }, { key: "ip", label: "IP", type: "mono" }, { key: "agent", label: t("Browser", "المتصفح") }]} />
    </>
  );
}
