import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";

/** The signed-in app: sidebar shell. Signed-out visitors only reach /sign-in here (middleware). */
export default async function AppLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const jar = await cookies();
  const signedIn = jar.has("better-auth.session_token") || jar.has("__Secure-better-auth.session_token");
  return signedIn ? <Shell locale={locale}>{children}</Shell> : <main className="mx-auto max-w-md px-4 py-16">{children}</main>;
}
