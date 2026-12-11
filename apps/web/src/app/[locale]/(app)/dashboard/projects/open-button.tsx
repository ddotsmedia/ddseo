"use client";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { setCtx } from "@/lib/client";
import { lp } from "@/lib/paths";

export function OpenProject({ org, project, label }: { org: string; project: string; label: string }) {
  const router = useRouter();
  const locale = useLocale();
  return <button className="btn btn-ghost" onClick={() => { setCtx(org, project); router.push(`${lp(locale)}/dashboard`); router.refresh(); }}>{label}</button>;
}
