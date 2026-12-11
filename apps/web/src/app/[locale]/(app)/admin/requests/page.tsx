import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function Requests({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ state?: string }> }) {
  const { locale } = await params; const { state } = await searchParams; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<Record<string, unknown>[]>(`/api/admin/requests${state ? `?state=${encodeURIComponent(state)}` : ""}`);
  const actions: RowAction[] = [
    { label: t("Approve", "موافقة"), path: "/api/admin/requests/{id}/approve", undo: true, when: { field: "state", ne: "approved" } },
    { label: t("Reject", "رفض"), path: "/api/admin/requests/{id}/reject", prompt: t("Reason (sent to the requester):", "السبب (يُرسل لصاحب الطلب):"), promptKey: "reason", danger: true, when: { field: "state", ne: "approved" } },
  ];
  return (
    <>
      <PageTitle sub={t("Free licence requests from the public form. Turn on manual approval in Settings to hold verified requests here.", "طلبات التراخيص المجانية من النموذج العام. فعّل الموافقة اليدوية من الإعدادات لإبقاء الطلبات الموثّقة هنا.")}>{t("Licence requests", "طلبات التراخيص")}</PageTitle>
      <p className="mb-3 flex gap-3 text-sm">{[["", t("All", "الكل")], ["pending", t("Pending", "معلّق")], ["approved", t("Approved", "موافق")], ["rejected", t("Rejected", "مرفوض")], ["unverified", t("Unverified", "غير موثّق")]].map(([f, l]) => <a key={f} className="underline" href={`${lp(locale)}/admin/requests${f ? `?state=${f}` : ""}`}>{l}</a>)}</p>
      {r.ok ? <DataTable labels={tableLabels(locale)} rows={r.data} actions={actions} filterKey="requests" bulk={[{ label: t("Approve selected", "الموافقة على المحدد"), path: "/api/admin/requests/bulk-approve", when: { field: "state", ne: "approved" } }]} cols={[
        { key: "email", label: "Email" }, { key: "company", label: t("Company", "الشركة") }, { key: "site", label: t("Site", "الموقع") }, { key: "note", label: t("Note", "ملاحظة") }, { key: "phone", label: t("Phone", "الهاتف") }, { key: "created_at", label: t("Requested", "الطلب"), type: "datetime" },
        { key: "state", label: t("State", "الحالة"), type: "badge" }, { key: "reject_reason", label: t("Reject reason", "سبب الرفض") }, { key: "decided_by", label: t("Decided by", "القرار من") },
      ]} /> : <p role="alert" className="card">{t("Could not load requests.", "تعذر تحميل الطلبات.")}</p>}
    </>
  );
}
