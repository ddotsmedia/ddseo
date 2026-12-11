import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { CreateBatch, RowActions } from "../admin-client";
import { DataTable } from "@/components/admin-ui";
import { tableLabels, tx } from "@/components/admin-server";
import { lp } from "@/lib/paths";

type L = { id: string; key_hint: string; batch: string | null; bound_email: string | null; bound_domain: string | null; status: string; suspended: boolean; state: string; daysLeft: number | null; org_name: string | null; redeemed_email: string | null; renewal_requested_at: string | null };

export default async function Admin({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("adminUi");
  const res = await apiGet<L[]>("/api/admin/licences");
  if (!res.ok) return <p role="alert" className="card text-[var(--muted)]">{t("notAdmin")}</p>;
  const rows = res.data;
  const hist = await apiGet<Record<string, unknown>[]>("/api/admin/licences/history");
  const tt = tx(locale);
  const trials = await apiGet<Record<string, unknown>[]>("/api/admin/trials");
  const count = (s: string) => rows.filter((r) => r.state === s).length;
  return (
    <section className="grid gap-5">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <div className="grid gap-3 sm:grid-cols-4">
        {(["unused", "active", "expired", "revoked"] as const).map((s) => <div key={s} className="card"><div className="text-sm text-[var(--muted)]">{t(`state.${s}`)}</div><div className="text-2xl font-semibold">{count(s)}</div></div>)}
      </div>
      <CreateBatch />
      <p className="text-sm"><a className="underline" href="/api/admin/licences/export.csv">{tt("Export all licences (CSV, key hints only)", "تصدير كل التراخيص (CSV، آخر 4 خانات فقط)")}</a></p>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-start text-sm">
          <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{t("key")}</th><th className="p-3 text-start">{t("batch")}</th><th className="p-3 text-start">{t("status")}</th><th className="p-3 text-start">{t("workspace")}</th><th className="p-3 text-start">{t("daysLeft")}</th><th className="p-3" /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
              <td className="p-3 font-mono">…{r.key_hint}{r.bound_email ? ` · ${r.bound_email}` : r.bound_domain ? ` · @${r.bound_domain}` : ""}</td>
              <td className="p-3">{r.batch}</td>
              <td className="p-3">{r.suspended ? t("state.suspended") : t(`state.${r.state}`)}{r.renewal_requested_at ? ` · ${t("renewalAsked")}` : ""}</td>
              <td className="p-3">{r.org_name ?? "—"}{r.redeemed_email ? <span className="block text-xs text-[var(--muted)]">{r.redeemed_email}</span> : null}</td>
              <td className="p-3">{r.daysLeft ?? "—"}</td>
              <td className="p-3"><RowActions id={r.id} status={r.status} suspended={r.suspended} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <h2 className="font-medium">{tt("Trials", "التجارب")}</h2>
      {trials.ok && <DataTable labels={tableLabels(locale)} searchable={false} rows={trials.data} rowKey="id" cols={[{ key: "email", label: tt("Email", "البريد") }, { key: "state", label: tt("State", "الحالة"), type: "badge" }, { key: "daysLeft", label: tt("Days left", "الأيام المتبقية"), type: "num" }, { key: "started_at", label: tt("Started (verified)", "البدء (التأكيد)"), type: "datetime" }, { key: "ends_at", label: tt("Ends", "الانتهاء"), type: "datetime" }, { key: "extended_days", label: tt("Extended (days)", "تمديد (أيام)"), type: "num" }, { key: "org_name", label: tt("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{org_id}` }]} />}
      <h2 className="font-medium">{tt("Redemption history", "سجل التفعيل")}</h2>
      {hist.ok && <DataTable labels={tableLabels(locale)} searchable={false} rows={hist.data} cols={[{ key: "redeemed_at", label: tt("Redeemed", "التفعيل"), type: "datetime" }, { key: "key_hint", label: tt("Key", "المفتاح"), type: "mono" }, { key: "org_name", label: tt("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{redeemed_org}` }, { key: "redeemed_by", label: "Email" }, { key: "expires_at", label: tt("Expires", "الانتهاء"), type: "date" }]} />}
    </section>
  );
}
