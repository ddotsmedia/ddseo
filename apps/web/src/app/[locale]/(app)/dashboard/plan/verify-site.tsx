"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { toast } from "@/components/toast";
import { CopyButton } from "@/components/copy-button";

type Info = { verified: boolean; method: string | null; domain: string; metaTag: string; txtValue: string; unlocks: number };

/** Optional: prove you own the site (GSC, DNS TXT or meta tag) to unlock a bigger free crawl. */
export function VerifySite({ org, project, info }: { org: string; project: string; info: Info }) {
  const t = useTranslations("planUi");
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function check(method: "meta" | "dns" | "gsc") {
    setBusy(method); setMsg(null);
    const r = await post(`/api/projects/${project}/verification/check`, org, { method });
    setBusy(null);
    if (!r.ok) { setMsg(r.error ?? t("verifyFailed")); return; }
    if (r.data.verified) { toast(t("verified", { n: info.unlocks })); router.refresh(); } else setMsg(t(`why.${r.data.reason}`));
  }
  if (info.verified) return <p role="status" className="text-sm text-[var(--accent)]" data-testid="verified">{t("verified", { n: info.unlocks })} ({info.method})</p>;
  return (
    <div className="grid gap-4 text-sm" data-testid="verify-site">
      <div><b>{t("viaMeta")}</b><p className="text-[var(--muted)]">{t("viaMetaHelp", { domain: info.domain })}</p><div className="mt-1 flex items-center gap-2"><code className="block overflow-x-auto rounded bg-[var(--surface)] px-2 py-1" dir="ltr">{info.metaTag}</code><CopyButton text={info.metaTag} /></div><button className="btn btn-ghost mt-2" disabled={!!busy} onClick={() => check("meta")}>{busy === "meta" ? t("checking") : t("checkNow")}</button></div>
      <div><b>{t("viaDns")}</b><p className="text-[var(--muted)]">{t("viaDnsHelp", { domain: info.domain })}</p><div className="mt-1 flex items-center gap-2"><code className="block overflow-x-auto rounded bg-[var(--surface)] px-2 py-1" dir="ltr">{info.txtValue}</code><CopyButton text={info.txtValue} /></div><button className="btn btn-ghost mt-2" disabled={!!busy} onClick={() => check("dns")}>{busy === "dns" ? t("checking") : t("checkNow")}</button></div>
      <div><b>{t("viaGsc")}</b><p className="text-[var(--muted)]">{t("viaGscHelp")}</p><button className="btn btn-ghost mt-2" disabled={!!busy} onClick={() => check("gsc")}>{busy === "gsc" ? t("checking") : t("checkNow")}</button></div>
      {msg && <p role="alert" className="text-[var(--danger)]">{msg}</p>}
    </div>
  );
}
