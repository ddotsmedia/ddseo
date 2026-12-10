import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { DataTable } from "@/components/admin-ui";

export default async function Audit({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params; const sp = await searchParams; setRequestLocale(locale);
  const t = tx(locale);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && ["actor", "action", "target", "from", "to"].includes(k)) as [string, string][]).toString();
  const r = await apiGet<Record<string, unknown>[]>(`/api/admin/audit?limit=200${qs ? `&${qs}` : ""}`);
  return (
    <>
      <PageTitle>{t("Audit log", "سجل التدقيق")}</PageTitle>
      <form method="get" className="card mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {([["actor", t("Who", "من")], ["action", t("Action", "الإجراء")], ["target", t("Target", "الهدف")]] as const).map(([k, l]) => <label key={k} className="grid gap-1 text-sm">{l}<input name={k} defaultValue={sp[k]} className="input" /></label>)}
        <label className="grid gap-1 text-sm">{t("From", "من تاريخ")}<input name="from" type="date" defaultValue={sp.from} className="input" /></label>
        <label className="grid gap-1 text-sm">{t("To", "إلى تاريخ")}<input name="to" type="date" defaultValue={sp.to} className="input" /></label>
        <div className="flex items-end gap-2"><button className="btn">{t("Filter", "تصفية")}</button><a className="btn btn-ghost" href={`/api/admin/audit.csv${qs ? `?${qs}` : ""}`}>CSV</a></div>
      </form>
      {r.ok ? <DataTable labels={tableLabels(locale)} pageSize={25} rows={r.data} cols={[{ key: "at", label: t("When", "متى"), type: "datetime" }, { key: "actor_email", label: t("Who", "من") }, { key: "action", label: t("Action", "الإجراء"), type: "badge" }, { key: "target", label: t("Target", "الهدف") }, { key: "before", label: t("Before", "قبل"), type: "json" }, { key: "after", label: t("After", "بعد"), type: "json" }, { key: "ip", label: "IP", type: "mono" }]} /> : <p role="alert" className="card">{t("Could not load the audit log (check the filter dates).", "تعذر تحميل السجل (راجع تواريخ التصفية).")}</p>}
    </>
  );
}
