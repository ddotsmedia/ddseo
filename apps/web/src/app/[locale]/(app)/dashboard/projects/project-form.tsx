"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { post, setCtx } from "@/lib/client";
import { lp } from "@/lib/paths";

export function ProjectForm({ org }: { org: string }) {
  const t = useTranslations("projectsUi");
  const router = useRouter();
  const locale = useLocale();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; existing?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);   // state updates are async: a ref stops a fast double-click from sending two requests
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setSaving(true);
    try { await save(e.currentTarget); } finally { inFlight.current = false; setSaving(false); }
  }
  async function save(form: HTMLFormElement) {
    const f = new FormData(form);
    const raw = String(f.get("domain")).trim();
    const rootUrl = raw.includes("://") ? raw : `https://${raw}`;
    let name = String(f.get("name") ?? "").trim();
    if (!name) { try { name = new URL(rootUrl).host; } catch { setMsg({ ok: false, text: `${t("failed")} ${t("badUrl")}` }); return; } }
    const r = await post("/api/projects", org, { name, rootUrl, country: f.get("country") || undefined, lang: f.get("lang") || undefined });
    if (r.ok) { form.reset(); setMsg(null); setCtx(org, r.data.id); router.push(`${lp(locale)}/dashboard`); router.refresh(); } else if (r.status === 409 && r.data?.existingProjectId) setMsg({ ok: false, text: t("duplicate", { domain: r.data.domain }), existing: r.data.existingProjectId });
    else setMsg({ ok: false, text: `${t("failed")} ${r.error}` });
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
      <button className="btn w-fit" disabled={saving}>{saving ? t("creating") : t("create")}</button>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-[var(--accent)]" : "text-sm text-[var(--danger)]"}>
          {msg.text}
          {msg.existing && <> <button type="button" className="font-medium underline" onClick={() => { setCtx(org, msg.existing!); router.push(`${lp(locale)}/dashboard`); router.refresh(); }}>{t("openIt")}</button></>}
        </p>
      )}
    </form>
  );
}
