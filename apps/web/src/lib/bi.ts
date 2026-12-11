/** Inline English/Arabic text for the plan 2S pages: x = bi(locale); x("English", "العربية"). */
export const bi = (locale: string) => (en: string, ar: string) => (locale === "ar" ? ar : en);
export const ROLE_NAME: Record<string, { en: string; ar: string }> = { owner: { en: "Owner", ar: "المالك" }, admin: { en: "Admin", ar: "مدير" }, analyst: { en: "Analyst", ar: "محلل" }, client_viewer: { en: "Viewer", ar: "مشاهد" } };
