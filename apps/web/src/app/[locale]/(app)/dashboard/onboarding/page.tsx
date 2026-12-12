import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { resolveCtx } from "@/lib/api";
import { Wizard } from "./wizard";
import { lp } from "@/lib/paths";
import { headers } from "next/headers";
import { apiGet } from "@/lib/api";
import { isAdminHost, shouldShowOnboarding } from "@/lib/onboarding-gate";

/** Three questions: your website, your competitors, your topics. Centred single column. */
export default async function Onboarding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx();
  if (!org) redirect(`${lp(locale)}/dashboard`);
  if (!project) {
    // Same gate as the dashboard (lib/onboarding-gate.ts): owner workspace -> dashboard card, admin host -> admin.
    const plan = await apiGet<{ ownerWorkspace?: boolean }>("/api/plan", org);
    const h = (await headers()).get("x-forwarded-host") ?? (await headers()).get("host");
    if (isAdminHost(h, process.env.ADMIN_HOST)) redirect(`${lp(locale)}/admin`);
    if (!shouldShowOnboarding({ ownerWorkspace: !plan.ok || plan.data.ownerWorkspace === true, projects: 0 }, h, process.env.ADMIN_HOST)) redirect(`${lp(locale)}/dashboard`);
  }
  return <Wizard org={org} locale={locale} />;
}
