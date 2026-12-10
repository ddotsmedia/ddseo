import { redirect } from "next/navigation";

/** The licence key is now an upgrade on the Plan page; old links keep working. */
export default async function LicenceRedirect({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/plan`);
}
