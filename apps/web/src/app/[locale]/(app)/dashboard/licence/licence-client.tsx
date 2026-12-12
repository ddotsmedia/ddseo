"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { toast } from "@/components/toast";

export function RedeemForm({ org }: { org: string }) {
  const t = useTranslations("licenceUi");
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const r = await post("/api/licences/redeem", org, { key: new FormData(e.currentTarget).get("key"), orgId: org });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: t("redeemed") } : { ok: false, text: r.error ?? t("redeemFailed") });
    if (r.ok) toast(t("redeemed"));
    if (r.ok) router.refresh();
  }
  return (
    <form onSubmit={submit} className="grid gap-3" data-testid="redeem-form">
      <label className="grid gap-1 text-sm">{t("key")}<input name="key" required placeholder="DDSEO-XXXX-XXXX-XXXX" className="input font-mono" /></label>
      <button className="btn w-fit" disabled={busy}>{t("redeemBtn")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
    </form>
  );
}

export function RenewalButton({ org }: { org: string }) {
  const t = useTranslations("licenceUi");
  const [done, setDone] = useState(false);
  return done ? <span role="status" className="text-sm text-[var(--accent)]">{t("renewalSent")}</span> : <button className="btn" onClick={async () => { const r = await post("/api/licence/request-renewal", org); setDone(r.ok); }}>{t("requestRenewal")}</button>;
}
