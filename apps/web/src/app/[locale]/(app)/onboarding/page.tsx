import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { resolveCtx } from "@/lib/api";
import { Wizard } from "./wizard";

/** Three questions: your website, your competitors, your topics. Centred single column. */
export default async function Onboarding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org } = await resolveCtx();
  if (!org) redirect(`/${locale}`);
  return <Wizard org={org} locale={locale} />;
}
