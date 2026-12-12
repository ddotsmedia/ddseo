"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { post, setCtx } from "@/lib/client";
import { toast } from "./toast";

/** One field: website -> project (market and language detected) -> first crawl, in one click. */
export function OneBox({ org }: { org: string }) {
  const t = useTranslations("easy");
  const locale = useLocale();
  const router = useRouter();
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const lock = useRef(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    if (site.trim().length < 3 || !site.includes(".")) { setErr(t("oneBoxBad")); return; }
    lock.current = true; setBusy(true); setErr(null); setExisting(null);
    const r = await post("/api/projects/quick", org, { site, locale });
    if (r.ok) {
      setCtx(org, r.data.projectId);
      toast(r.data.crawlError ? t("oneBoxNoCrawl", { reason: r.data.crawlError }) : t("oneBoxStarted"), r.data.crawlError ? "error" : "ok");
      router.refresh();
    } else if (r.status === 409 && r.data?.existingProjectId) { setErr(t("oneBoxDup")); setExisting(r.data.existingProjectId); }
    else if (r.status === 400) setErr(t("oneBoxBad"));
    else setErr(r.error ?? null);
    lock.current = false; setBusy(false);
  }
  return (
    <section className="card mx-auto max-w-xl text-center" data-testid="no-project">
      <h1 className="text-2xl font-semibold">{t("oneBoxTitle")}</h1>
      <p className="mt-2 text-[var(--muted)]">{t("oneBoxBody")}</p>
      <form onSubmit={go} className="mt-5 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input value={site} onChange={(e) => setSite(e.target.value)} className="input min-w-0 text-start" dir="ltr" placeholder={t("oneBoxPlaceholder")} aria-label={t("oneBoxTitle")} inputMode="url" autoComplete="url" required />
        <button type="submit" className="btn" disabled={busy}>{busy ? t("oneBoxWorking") : t("oneBoxButton")}</button>
      </form>
      <p className="mt-2 text-xs text-[var(--muted)]">{t("oneBoxHint")}</p>
      {err && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{err}{existing && <> <button type="button" className="font-medium underline" onClick={() => { setCtx(org, existing); router.refresh(); }}>{t("oneBoxOpen")}</button></>}</p>}
    </section>
  );
}
