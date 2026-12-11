import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { resolveCtx } from "@/lib/api";
import { Wizard } from "./wizard";
import { lp } from "@/lib/paths";

/** Three questions: your website, your competitors, your topics. Centred single column. */
export default async function Onboarding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org } = await resolveCtx();
  if (!org) redirect(`${lp(locale)}/dashboard`);
  return <Wizard org={org} locale={locale} />;
}
