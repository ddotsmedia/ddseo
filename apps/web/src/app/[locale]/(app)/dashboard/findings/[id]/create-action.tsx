"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { post } from "@/lib/client";
import { lp } from "@/lib/paths";

export function CreateAction({ org, project, findingId, title, label }: { org: string; project: string; findingId: string; title: string; label: string }) {
  const router = useRouter();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  return (
    <button className="btn" disabled={busy} onClick={async () => { setBusy(true); const r = await post(`/api/projects/${project}/actions`, org, { title: `Fix: ${title}`, findingId }); setBusy(false); if (r.ok) router.push(`${lp(locale)}/dashboard/actions`); }}>{label}</button>
  );
}
