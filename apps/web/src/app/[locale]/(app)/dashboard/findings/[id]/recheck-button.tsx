"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { toast } from "@/components/toast";

/** "Mark as fixed -> re-check this page". Page-level rules are re-fetched right away; site-wide rules start a new check. */
export function RecheckButton({ org, findingId, pageLocal, disabled }: { org: string; findingId: string; pageLocal: boolean; disabled?: boolean }) {
  const t = useTranslations("easy");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const lock = useRef(false);
  async function go() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMsg(null);
    const r = await post(`/api/findings/${findingId}/recheck`, org, {});
    let text = t("recheckFail"), ok = false;
    if (r.ok) {
      const o = r.data?.outcome as string;
      const left = (r.data?.stillPresent?.length ?? 0) + (r.data?.unknown?.length ?? 0) + (r.data?.remaining ?? 0);
      ({ fixed: () => { text = t("recheckFixed"); ok = true; }, partly_fixed: () => { text = t("recheckPartly", { n: Math.max(1, r.data?.remaining ?? left) }); ok = true; }, still_present: () => { text = t("recheckStill"); }, unknown: () => { text = t("recheckUnknown"); }, full_crawl_queued: () => { text = t("recheckFull"); ok = true; }, already_closed: () => { text = t("recheckClosed"); ok = true; } } as Record<string, () => void>)[o]?.();
      router.refresh();
    } else if (r.error) text = r.error;
    setMsg({ text, ok }); toast(text, ok ? "ok" : "error");
    lock.current = false; setBusy(false);
  }
  return (
    <div>
      <button type="button" className="btn" onClick={go} disabled={busy || disabled}>{busy ? t("checking") : pageLocal ? t("markFixed") : t("markFixedFull")}</button>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-[var(--accent)]" : "text-[var(--muted)]"}`}>{msg.text}</p>}
    </div>
  );
}
