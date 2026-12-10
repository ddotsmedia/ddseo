import type { ReactNode } from "react";
import { seo } from "@/lib/seo";

export const generateMetadata = seo("/free-audit", { en: "Free website audit (50 pages)", ar: "فحص مجاني للموقع (50 صفحة)" }, { en: "Crawl up to 50 pages free and see the top findings.", ar: "ازحف حتى 50 صفحة مجانًا واطلع على أهم الملاحظات." });
export default function Layout({ children }: { children: ReactNode }) { return children; }
