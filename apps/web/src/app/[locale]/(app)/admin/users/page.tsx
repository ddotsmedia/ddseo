import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function Users({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ filter?: string }> }) {
  const { locale } = await params; const { filter } = await searchParams; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<Record<string, unknown>[]>(`/api/admin/users${filter ? `?filter=${encodeURIComponent(filter)}` : ""}`);
  const actions: RowAction[] = [
    { label: t("Disable", "تعطيل"), path: "/api/admin/users/{id}/disable", confirm: t("Disable this user and sign them out?", "تعطيل هذا المستخدم وتسجيل خروجه؟"), danger: true, when: { field: "disabled_at", eq: null } },
    { label: t("Enable", "تفعيل"), path: "/api/admin/users/{id}/enable", when: { field: "disabled_at", ne: null } },
  ];
  return (
    <>
      <PageTitle>{t("Users", "المستخدمون")}</PageTitle>
      <p className="mb-3 flex gap-3 text-sm">{[["", t("All", "الكل")], ["disabled", t("Disabled", "معطّل")], ["unverified", t("Unverified", "غير موثّق")], ["no2fa", t("No 2FA", "بدون خطوتين")]].map(([f, l]) => <a key={f} className="underline" href={`${lp(locale)}/admin/users${f ? `?filter=${f}` : ""}`}>{l}</a>)}</p>
      {r.ok ? <DataTable labels={tableLabels(locale)} rows={r.data} actions={actions} filterKey="users" cols={[
        { key: "email", label: "Email", href: `${lp(locale)}/admin/users/{id}` }, { key: "name", label: t("Name", "الاسم") }, { key: "created_at", label: t("Signed up", "التسجيل"), type: "date" },
        { key: "last_sign_in", label: t("Last sign-in", "آخر دخول"), type: "datetime" }, { key: "workspaces", label: t("Workspaces", "المساحات"), type: "num" }, { key: "verified", label: t("Verified", "موثّق"), type: "bool" },
        { key: "two_factor", label: "2FA", type: "bool" }, { key: "is_admin", label: t("Admin", "مسؤول"), type: "bool" }, { key: "disabled_at", label: t("Disabled", "معطّل"), type: "date" },
      ]} /> : <p role="alert" className="card">{t("Could not load users.", "تعذر تحميل المستخدمين.")}</p>}
    </>
  );
}
