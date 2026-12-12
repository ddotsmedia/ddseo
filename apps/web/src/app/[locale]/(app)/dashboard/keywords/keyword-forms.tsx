"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";

export function AddKeywords({ org, project }: { org: string; project: string }) {
  const t = useTranslations("keywordsUi");
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lang = String(f.get("lang"));
    const keywords = String(f.get("keywords")).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((text) => ({ text, lang }));
    const r = await post(`/api/projects/${project}/keyword-sets`, org, { name: f.get("name"), keywords });
    if (r.ok) { setMsg({ ok: true, text: t("added") }); (e.target as HTMLFormElement).reset(); router.refresh(); } else setMsg({ ok: false, text: `${t("addFailed")} ${r.error}` });
  }
  return (
    <form onSubmit={submit} className="card grid max-w-xl gap-3">
      <h2 className="font-medium">{t("addSet")}</h2>
      <label className="grid gap-1 text-sm">{t("setName")}<input name="name" required maxLength={120} className="input" /></label>
      <label className="grid gap-1 text-sm">{t("language")}<select name="lang" className="input"><option value="en">English</option><option value="ar">العربية</option></select></label>
      <label className="grid gap-1 text-sm">{t("keywordsHelp")}<textarea name="keywords" required rows={5} className="input" /></label>
      <button className="btn w-fit">{t("add")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>{msg.text}</p>}
    </form>
  );
}

export function CheckRanks({ org, project }: { org: string; project: string }) {
  const t = useTranslations("keywordsUi");
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const r = await post(`/api/projects/${project}/rank-check`, org);
    setBusy(false);
    setMsg(r.ok ? t("queued") : r.data?.message === "dataforseo_not_configured" ? t("notConfigured") : `${t("checkFailed")} ${r.error}`);
    if (r.ok) router.refresh();
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn" disabled={busy} onClick={run}>{t("checkRanks")}</button>
      {msg && <span role="status" className="text-sm text-[var(--muted)]">{msg}</span>}
    </div>
  );
}
