import type { ReactNode } from "react";
import { PublicShell } from "@/components/public-shell";

export default async function PublicLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <PublicShell locale={locale}>{children}</PublicShell>;
}
