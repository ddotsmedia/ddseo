import { home, lp } from "@/lib/paths";
import type { ReactNode } from "react";
import Link from "next/link";
import { LocaleToggle, PublicAuthLinks } from "./shell-client";
import { t2 } from "@/lib/public-content";
import { SiteBanner } from "./site-banner";
import { MobileBar } from "./mobile-bar";

export function PublicShell({ locale, children }: { locale: string; children: ReactNode }) {
  const L = (p: string) => (p === "/welcome" ? home(locale) : `${lp(locale)}${p}`);
  const nav: [string, { en: string; ar: string }][] = [
    ["/welcome", { en: "Home", ar: "الرئيسية" }], ["/tools", { en: "Free tools", ar: "أدوات مجانية" }], ["/pricing", { en: "Pricing", ar: "الأسعار" }], ["/sample-report", { en: "Sample report", ar: "تقرير نموذجي" }],
    ["/agencies", { en: "Agencies", ar: "الوكالات" }], ["/resources", { en: "Resources", ar: "الموارد" }], ["/contact", { en: "Contact", ar: "تواصل" }],
  ];
  const more: [string, { en: string; ar: string }][] = [
    ["/methodology", { en: "Methodology", ar: "المنهجية" }], ["/data-sources", { en: "Data sources", ar: "مصادر البيانات" }], ["/compare", { en: "Compare tools", ar: "قارن الأدوات" }], ["/old-vs-new-seo", { en: "Old vs new SEO", ar: "السيو القديم والجديد" }],
    ["/tour", { en: "60-second tour", ar: "جولة في 60 ثانية" }], ["/free-audit", { en: "Free audit", ar: "فحص مجاني" }], ["/free-ai-check", { en: "AI check", ar: "فحص الذكاء" }],
    ["/uae-gcc", { en: "UAE and GCC", ar: "الإمارات والخليج" }], ["/faq", { en: "FAQ", ar: "الأسئلة الشائعة" }], ["/changelog", { en: "Changelog", ar: "سجل التغييرات" }], ["/status", { en: "Status", ar: "الحالة" }],
  ];
  const legal: [string, { en: string; ar: string }][] = [
    ["terms", { en: "Terms", ar: "الشروط" }], ["privacy", { en: "Privacy", ar: "الخصوصية" }], ["refund", { en: "Refunds", ar: "الاسترداد" }], ["data-retention", { en: "Data retention", ar: "الاحتفاظ بالبيانات" }],
  ];
  return (
    <div className="flex min-h-screen flex-col pb-16 md:pb-0">
      <SiteBanner locale={locale} />
      <header className="public-header">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <Link href={L("/welcome")} className="brand text-xl">DDSEO</Link>
          <nav className="flex flex-wrap gap-4 text-sm">{nav.map(([h, l]) => <Link key={h} href={L(h)} className="py-2 hover:underline">{t2(l, locale)}</Link>)}</nav>
          <div className="ms-auto flex items-center gap-2">
            <LocaleToggle locale={locale} label={locale === "ar" ? "English" : "العربية"} prominent />
            <PublicAuthLinks locale={locale} labels={{ signIn: t2({ en: "Sign in", ar: "تسجيل الدخول" }, locale), start: t2({ en: "Start free", ar: "ابدأ مجانًا" }, locale), dashboard: t2({ en: "Go to dashboard", ar: "الذهاب إلى لوحة التحكم" }, locale) }} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-[1200px] flex-1 px-4 py-10">{children}</main>
      <footer className="border-t border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap gap-x-5 gap-y-1 px-4 pt-5">
          {more.map(([h, l]) => <Link key={h} href={L(h)} className="hover:underline">{t2(l, locale)}</Link>)}
        </div>
        <div className="mx-auto flex max-w-[1200px] flex-wrap gap-x-5 gap-y-1 px-4 py-5">
          {legal.map(([d, l]) => <Link key={d} href={L(`/legal/${d}`)} className="hover:underline">{t2(l, locale)}</Link>)}
          <Link href={L("/request-licence")} className="hover:underline">{t2({ en: "Get a Growth key", ar: "احصل على مفتاح Growth" }, locale)}</Link>
          <span className="ms-auto">© DDSEO · v{process.env.NEXT_PUBLIC_APP_VERSION ?? "dev"}</span>
        </div>
      </footer>
      <MobileBar locale={locale} />
    </div>
  );
}
