import type { ReactNode } from "react";
import Link from "next/link";
import { LocaleToggle } from "./shell-client";
import { t2 } from "@/lib/public-content";
import { SiteBanner } from "./site-banner";

export function PublicShell({ locale, children }: { locale: string; children: ReactNode }) {
  const L = (p: string) => `/${locale}${p}`;
  const nav: [string, { en: string; ar: string }][] = [
    ["/welcome", { en: "Home", ar: "الرئيسية" }], ["/methodology", { en: "Methodology", ar: "المنهجية" }], ["/compare", { en: "Compare tools", ar: "قارن الأدوات" }], ["/old-vs-new-seo", { en: "Old vs new SEO", ar: "السيو القديم والجديد" }],
    ["/free-audit", { en: "Free audit", ar: "فحص مجاني" }], ["/free-ai-check", { en: "AI check", ar: "فحص الذكاء" }],
  ];
  const legal: [string, { en: string; ar: string }][] = [
    ["terms", { en: "Terms", ar: "الشروط" }], ["privacy", { en: "Privacy", ar: "الخصوصية" }], ["refund", { en: "Refunds", ar: "الاسترداد" }], ["data-retention", { en: "Data retention", ar: "الاحتفاظ بالبيانات" }],
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <SiteBanner locale={locale} />
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <Link href={L("/welcome")} className="text-lg font-semibold">DDSEO</Link>
          <nav className="flex flex-wrap gap-4 text-sm">{nav.map(([h, l]) => <Link key={h} href={L(h)} className="hover:underline">{t2(l, locale)}</Link>)}</nav>
          <div className="ms-auto flex items-center gap-2">
            <LocaleToggle locale={locale} label={locale === "ar" ? "English" : "العربية"} />
            <Link href={L("/sign-in")} className="btn btn-ghost">{t2({ en: "Sign in", ar: "تسجيل الدخول" }, locale)}</Link>
            <Link href={L("/request-licence")} className="btn">{t2({ en: "Free licence", ar: "ترخيص مجاني" }, locale)}</Link>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-5xl flex-1 px-4 py-10">{children}</main>
      <footer className="border-t border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)]">
        <div className="mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-1 px-4 py-5">
          {legal.map(([d, l]) => <Link key={d} href={L(`/legal/${d}`)} className="hover:underline">{t2(l, locale)}</Link>)}
          <span className="ms-auto">© DDSEO · v{process.env.NEXT_PUBLIC_APP_VERSION ?? "dev"}</span>
        </div>
      </footer>
    </div>
  );
}
