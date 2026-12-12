"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";

export function AddCohort({ org, project }: { org: string; project: string }) {
  const t = useTranslations("geoUi");
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lines = (k: string) => String(f.get(k)).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const aliases = lines("aliases").map((alias) => ({ alias, script: /[؀-ۿ]/.test(alias) ? "arabic" : "latin" }));
    const r = await post(`/api/projects/${project}/cohorts`, org, { name: f.get("name"), lang: f.get("lang"), region: f.get("region"), prompts: lines("prompts"), aliases });
    if (r.ok) { setMsg({ ok: true, text: t("created") }); router.refresh(); } else setMsg({ ok: false, text: `${t("createFailed")} ${r.error}` });
  }
  return (
    <form onSubmit={submit} className="card grid max-w-xl gap-3">
      <h2 className="font-medium">{t("addCohort")}</h2>
      <label className="grid gap-1 text-sm">{t("name")}<input name="name" required className="input" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{t("language")}<select name="lang" className="input"><option value="en">English</option><option value="ar">العربية</option></select></label>
        <label className="grid gap-1 text-sm">{t("region")}<input name="region" defaultValue="AE" maxLength={2} className="input" /></label>
      </div>
      <label className="grid gap-1 text-sm">{t("prompts")}<textarea name="prompts" required rows={4} className="input" /></label>
      <label className="grid gap-1 text-sm">{t("aliases")}<textarea name="aliases" required rows={3} className="input" /></label>
      <button className="btn w-fit">{t("create")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
    </form>
  );
}

export function CollectButton({ org, cohort }: { org: string; cohort: string }) {
  const t = useTranslations("geoUi");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button className="btn btn-ghost" onClick={async () => { const r = await post(`/api/cohorts/${cohort}/collect`, org); setMsg(r.ok ? t("queued") : r.data?.message === "dataforseo_not_configured" ? t("notConfigured") : `${t("collectFailed")} ${r.error}`); }}>{t("collect")}</button>
      {msg && <span role="status" className="text-xs text-[var(--muted)]">{msg}</span>}
    </span>
  );
}

export function CorrectButton({ org, answer, mentions }: { org: string; answer: string; mentions: boolean }) {
  const t = useTranslations("geoUi");
  const router = useRouter();
  return <button className="btn btn-ghost" onClick={async () => { await post(`/api/answers/${answer}/correct`, org, { mentionsBrand: !mentions }); router.refresh(); }}>{mentions ? t("markNoMention") : t("markMention")}</button>;
}
