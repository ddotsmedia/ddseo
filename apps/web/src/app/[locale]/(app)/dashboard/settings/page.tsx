import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusChip } from "@/components/chips";
import { AccountForms } from "./account-forms";
import { TwoFactor } from "./two-factor";
import { PrefsForm } from "./prefs-form";
import { AlertsForm } from "@/components/p1-misc";
import { DeleteAccount } from "@/components/no-workspace";
import { PageSub } from "@/components/page-sub";

const ITEMS = [
  ["google", "googleNeeds"], ["ga4", "ga4Needs"], ["bing", "bingNeeds"], ["psi", "psiNeeds"], ["resend", "resendNeeds"], ["r2", "r2Needs"],
] as const;

export default async function Settings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("settingsUi");
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="settings" />
      <h2 className="mt-4 font-medium">{t("connections")}</h2>
      <ul className="mt-3 grid gap-3">
        {ITEMS.map(([k, n]) => (
          <li key={k} className="card flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-medium">{t(k)}</div>
              <div className="mt-1 text-sm text-[var(--muted)]">{t("needs")}: {t(n)}</div>
            </div>
            <StatusChip kind="unknown" label={t("notConnected")} />
          </li>
        ))}
      </ul>
      <PrefsForm />
      <AlertsForm locale={locale} />
      <AccountForms />
      <TwoFactor />
      <DeleteAccount locale={locale} />
    </section>
  );
}
