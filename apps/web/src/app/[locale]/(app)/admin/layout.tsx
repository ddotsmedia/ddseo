import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { AdminNav, tx } from "@/components/admin-server";
import { AdminToolbar } from "@/components/admin-toolbar";
import { lp } from "@/lib/paths";

/** Admin section guard. The API enforces everything again on each call; this only picks the right message. */
export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = tx(locale);
  const st = await apiGet<{ admin: boolean; twoFactor: boolean; require2fa: boolean }>("/api/account/status");
  if (!st.ok || !st.data.admin) return <p role="alert" className="card text-[var(--muted)]">{t("This page is for platform admins only.", "هذه الصفحة للمسؤولين فقط.")}</p>;
  // First admin sign-in: no admin page until two-factor is enrolled. Settings is allow-listed on the admin host, so this cannot loop.
  if (st.data.require2fa && !st.data.twoFactor) redirect(`${lp(locale)}/dashboard/settings`);
  const strings = {
    search: t("Search", "بحث"), searchHint: t("Type at least 2 letters: users, workspaces, projects, licences or requests.", "اكتب حرفين على الأقل: مستخدمون أو مساحات أو مشاريع أو تراخيص أو طلبات."), placeholder: t("Search everything…", "ابحث في كل شيء…"), none: t("Nothing found.", "لا نتائج."),
    bell: t("Notifications", "الإشعارات"), nothingNew: t("Nothing needs you right now.", "لا شيء يحتاجك الآن."), markRead: t("Mark all as read", "تحديد الكل كمقروء"), done: t("Done", "تم"),
    kinds: { request: t("Licence request", "طلب ترخيص"), failed: t("Failed crawl", "زحف فاشل"), expiring: t("Licence ending", "ترخيص ينتهي") },
    types: { user: t("User", "مستخدم"), workspace: t("Workspace", "مساحة عمل"), project: t("Project", "مشروع"), licence: t("Licence", "ترخيص"), request: t("Request", "طلب") },
  };
  return <section><AdminToolbar locale={locale} s={strings} /><AdminNav locale={locale} />{children}</section>;
}
