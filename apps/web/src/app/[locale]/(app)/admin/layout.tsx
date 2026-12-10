import type { ReactNode } from "react";
import Link from "next/link";
import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { AdminNav, tx } from "@/components/admin-server";

/** Admin section guard. The API enforces everything again on each call; this only picks the right message. */
export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = tx(locale);
  const st = await apiGet<{ admin: boolean; twoFactor: boolean; require2fa: boolean }>("/api/account/status");
  if (!st.ok || !st.data.admin) return <p role="alert" className="card text-[var(--muted)]">{t("This page is for platform admins only.", "هذه الصفحة للمسؤولين فقط.")}</p>;
  if (st.data.require2fa && !st.data.twoFactor) return <p role="alert" className="card">{t("Admin access needs two-factor sign-in.", "الوصول للإدارة يتطلب تسجيل دخول بخطوتين.")} <Link className="underline" href={`/${locale}/settings`}>{t("Turn it on in Settings", "فعّله من الإعدادات")}</Link></p>;
  return <section><AdminNav locale={locale} />{children}</section>;
}
