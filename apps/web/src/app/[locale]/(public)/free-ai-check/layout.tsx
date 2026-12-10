import type { ReactNode } from "react";
import { seo } from "@/lib/seo";

export const generateMetadata = seo("/free-ai-check", { en: "Free AI visibility check", ar: "فحص مجاني للظهور في الذكاء الاصطناعي" }, { en: "Can AI crawlers read your site? Check the signals.", ar: "هل تستطيع زواحف الذكاء الاصطناعي قراءة موقعك؟ افحص الإشارات." });
export default function Layout({ children }: { children: ReactNode }) { return children; }
