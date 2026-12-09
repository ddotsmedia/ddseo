import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { RedeemForm, RenewalButton } from "./licence-client";

type Lic = { state: string; daysLeft: number | null; expiresAt: string | null; deleteAfter: string | null; limits: Record<string, number>; usage?: Record<string, number>; enforced?: boolean };

export default async function LicencePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("licenceUi");
  const ct = await getTranslations("common");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Lic>("/api/licence", org);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;
  const l = res.data;
  return (
    <section className="grid gap-5">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <div className="card max-w-xl">
        <div className="font-medium">{t(`state.${l.state}`)}</div>
        {l.state === "active" && <p className="text-sm text-[var(--muted)]">{t("daysLeft", { n: l.daysLeft ?? 0 })} · {t("expires", { date: new Date(l.expiresAt!).toLocaleDateString(locale) })}</p>}
        {l.state === "expired" && <p className="text-sm text-[var(--muted)]">{t("readOnly", { date: l.deleteAfter ? new Date(l.deleteAfter).toLocaleDateString(locale) : "" })}</p>}
        {(l.state === "expired" || (l.state === "active" && (l.daysLeft ?? 99) <= 15)) && <div className="mt-3"><RenewalButton org={org} /></div>}
        <h3 className="mt-4 text-sm font-medium">{t("limits")}</h3>
        <ul className="mt-1 grid gap-1 text-sm text-[var(--muted)]">{Object.entries(l.limits).map(([k, v]) => <li key={k}>{t(`limit.${k}`)}: {l.usage?.[k] !== undefined ? `${l.usage[k]!.toLocaleString(locale)} / ` : ""}{v.toLocaleString(locale)}</li>)}</ul>
      </div>
      {(l.state === "none" || l.state === "revoked") && <RedeemForm org={org} />}
    </section>
  );
}
