"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { del, get, post } from "@/lib/client";
import { toast } from "./toast";
import { lp } from "@/lib/paths";

/** Public read-only dashboard link: on/off toggle with an expiry (7, 30 or 90 days). One active link; turning it on again replaces it. */
export function ShareControl({ org, project }: { org: string; project: string }) {
  const t = useTranslations("easy");
  const locale = useLocale();
  const [st, setSt] = useState<{ active: boolean; expiresAt: string | null; viewCount?: number; lastViewedAt?: string | null } | null>(null);
  const [days, setDays] = useState(30);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void get(`/api/projects/${project}/report-share`, org).then((d) => setSt(d ?? { active: false, expiresAt: null })); }, [org, project]);
  async function on() {
    setBusy(true);
    const r = await post(`/api/projects/${project}/report-share`, org, { days });
    setBusy(false);
    if (!r.ok) { toast(t("shareFail"), "error"); return; }
    const url = `${window.location.origin}${lp(locale)}/shared/${r.data.token}`;
    setLink(url); setSt({ active: true, expiresAt: r.data.expiresAt, viewCount: 0, lastViewedAt: null });
    try { await navigator.clipboard.writeText(url); toast(t("shareCopied")); } catch { /* the link is shown below */ }
  }
  async function off() {
    setBusy(true);
    const r = await del(`/api/projects/${project}/report-share`, org);
    setBusy(false);
    if (!r.ok) { toast(t("shareFail"), "error"); return; }
    setLink(null); setSt({ active: false, expiresAt: null }); toast(t("shareStopped"));
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2" data-testid="share-control">
      <label className="flex items-center gap-1 text-sm"><span className="text-[var(--muted)]">{t("shareFor")}</span>
        <select className="input w-auto py-1" value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={busy} aria-label={t("shareFor")}>{[7, 30, 90].map((d) => <option key={d} value={d}>{t("shareDays", { n: d })}</option>)}</select></label>
      <button type="button" className="btn btn-ghost" onClick={on} disabled={busy}>{st?.active ? t("shareRenew") : t("shareCreate")}</button>
      {st?.active && <button type="button" className="btn btn-ghost" onClick={off} disabled={busy}>{t("shareStop")}</button>}
      {st?.active && st.expiresAt && <span className="text-xs text-[var(--muted)]" role="status" data-testid="share-status">{t("shareOnUntil", { date: new Date(st.expiresAt).toLocaleDateString(locale) })}</span>}
      {st?.active && <span className="text-xs text-[var(--muted)]" data-testid="share-views">{t("shareViews", { n: st.viewCount ?? 0 })}{st.lastViewedAt ? ` · ${t("shareLastViewed", { date: new Date(st.lastViewedAt).toLocaleDateString(locale) })}` : ""}</span>}
      {link && <input readOnly value={link} dir="ltr" className="input w-full text-xs" onFocus={(e) => e.currentTarget.select()} aria-label={t("shareCreate")} />}
    </div>
  );
}
