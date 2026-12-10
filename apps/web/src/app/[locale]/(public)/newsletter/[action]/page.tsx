import { notFound } from "next/navigation";
import { t2 } from "@/lib/public-content";
import { NewsletterAction } from "@/components/site-forms";

export const metadata = { robots: { index: false } };

export default async function Newsletter({ params }: { params: Promise<{ locale: string; action: string }> }) {
  const { locale, action } = await params;
  if (action !== "confirm" && action !== "unsubscribe") notFound();
  return <div><h1 className="mb-4 text-3xl font-semibold">{action === "confirm" ? t2({ en: "Confirm your subscription", ar: "أكّد اشتراكك" }, locale) : t2({ en: "Unsubscribe", ar: "إلغاء الاشتراك" }, locale)}</h1><NewsletterAction action={action} /></div>;
}
