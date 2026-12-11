import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { AdminForm, DataTable } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function Admins({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<{ admins: Record<string, unknown>[]; bootstrapFallback: string[] }>("/api/admin/admins");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load admins.", "تعذر تحميل المسؤولين.")}</p>;
  return (
    <>
      <PageTitle sub={t("Admin access follows the account's current email. The last admin cannot be removed. Admins need two-factor sign-in.", "صلاحية الإدارة تتبع البريد الحالي للحساب. لا يمكن حذف آخر مسؤول. يلزم تسجيل دخول بخطوتين.")}>{t("Admins", "المسؤولون")}</PageTitle>
      <AdminForm path="/api/admin/admins" fields={[{ name: "email", label: t("Add admin by email", "إضافة مسؤول بالبريد"), type: "email" }]} submit={t("Add admin", "إضافة")} okText={t("Added.", "تمت الإضافة.")} />
      {r.data.bootstrapFallback.length > 0 && <p className="mt-3 text-sm text-[var(--muted)]">{t("The table is empty, so the ADMIN_EMAILS fallback is active for:", "الجدول فارغ فيعمل الاحتياط ADMIN_EMAILS لـ:")} {r.data.bootstrapFallback.join(", ")}</p>}
      <div className="mt-4"><DataTable labels={tableLabels(locale)} searchable={false} rows={r.data.admins} actions={[{ label: t("Remove", "إزالة"), path: "/api/admin/admins/{email}", method: "DELETE", confirm: t("Remove this admin?", "إزالة هذا المسؤول؟"), danger: true }]} cols={[{ key: "email", label: "Email", href: `${lp(locale)}/admin/users/{user_id}` }, { key: "two_factor", label: "2FA", type: "bool" }, { key: "added_by", label: t("Added by", "أضافه") }, { key: "created_at", label: t("Added", "تاريخ الإضافة"), type: "date" }]} /></div>
    </>
  );
}
