import type { ReactNode } from "react";
import { seo } from "@/lib/seo";

export const generateMetadata = seo("/request-licence", { en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجاني" }, { en: "Upgrade to Growth for 90 days, free.", ar: "ارقَ إلى Growth لمدة 90 يومًا مجانًا." });
export default function Layout({ children }: { children: ReactNode }) { return children; }
