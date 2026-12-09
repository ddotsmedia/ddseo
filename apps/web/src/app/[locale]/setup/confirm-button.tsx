"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/client";

export function ConfirmButton({ org, project, item, label }: { org: string; project: string; item: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <button className="btn btn-ghost" disabled={busy} onClick={async () => { setBusy(true); await post(`/api/projects/${project}/setup/${item}/confirm`, org, {}); setBusy(false); router.refresh(); }}>{label}</button>;
}
