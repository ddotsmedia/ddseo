"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";
import { toast } from "@/components/toast";

export function CompetitorsForm({ org, project, initial }: { org: string; project: string; initial: { id: string; domain: string }[] }) {
  const t = useTranslations("geoUi");
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const domain = String(new FormData(form).get("domain") ?? "");
    setBusy(true); setErr(null);
    const r = await post(`/api/projects/${project}/competitors`, org, { domain });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? t("compFailed")); return; }
    form.reset(); toast(t("compAdded")); router.refresh();
  }
  async function remove(id: string) { const r = await post(`/api/competitors/${id}/remove`, org); if (r.ok) { toast(t("compRemoved")); router.refresh(); } else toast(t("compFailed"), "error"); }
  return (
    <div className="card grid max-w-xl gap-3" data-testid="competitors">
      {initial.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("compEmpty")}</p> : <ul className="grid gap-1">{initial.map((c) => <li key={c.id} className="flex items-center justify-between rounded border border-[var(--border)] px-3 py-1.5 text-sm"><span dir="ltr">{c.domain}</span><button type="button" className="text-[var(--danger)]" onClick={() => remove(c.id)} aria-label={t("compRemove", { c: c.domain })}>×</button></li>)}</ul>}
      {initial.length < 5 && <form onSubmit={add} className="flex gap-2"><input name="domain" required dir="ltr" className="input min-w-0 flex-1" placeholder="competitor.com" aria-label={t("compAdd")} /><button className="btn" disabled={busy}>{t("compAdd")}</button></form>}
      {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
    </div>
  );
}
