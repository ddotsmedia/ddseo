"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { post, setCtx } from "@/lib/client";

export function ProjectForm({ org }: { org: string }) {
  const t = useTranslations("projectsUi");
  const router = useRouter();
  const locale = useLocale();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(e.currentTarget);
    const raw = String(f.get("domain")).trim();
    const rootUrl = raw.includes("://") ? raw : `https://${raw}`;
    let name = String(f.get("name") ?? "").trim();
    if (!name) { try { name = new URL(rootUrl).host; } catch { setMsg({ ok: false, text: `${t("failed")} ${t("badUrl")}` }); return; } }
    const r = await post("/api/projects", org, { name, rootUrl, country: f.get("country") || undefined, lang: f.get("lang") || undefined });
    if (r.ok) { form.reset(); setMsg(null); setCtx(org, r.data.id); router.push(`/${locale}`); router.refresh(); } else setMsg({ ok: false, text: `${t("failed")} ${r.error}` });
  }
  return (
    <form onSubmit={submit} className="card mt-4 grid max-w-xl gap-3">
      <h2 className="font-medium">{t("add")}</h2>
      <label className="grid gap-1 text-sm">{t("name")}<input name="name" className="input" /></label>
      <label className="grid gap-1 text-sm">{t("domain")}<input name="domain" required placeholder="https://example.com" className="input" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm">{t("market")}<input name="country" defaultValue="AE" maxLength={2} className="input" /></label>
        <label className="grid gap-1 text-sm">{t("language")}<select name="lang" className="input"><option value="en">English</option><option value="ar">العربية</option></select></label>
      </div>
      <button className="btn w-fit">{t("create")}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-600"}>{msg.text}</p>}
    </form>
  );
}
