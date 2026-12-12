"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { get, post } from "@/lib/client";
import { toast } from "@/components/toast";

/** Enqueues a crawl and polls its status until it ends, then refreshes the page. */
export function CrawlButton({ org, project, activeRun, activeStatus, disabledReason }: { org: string; project: string; activeRun?: string; activeStatus?: string; disabledReason?: string }) {
  const t = useTranslations("overview");
  const router = useRouter();
  const [run, setRun] = useState<string | undefined>(activeStatus === "queued" || activeStatus === "running" ? activeRun : undefined);
  const [status, setStatus] = useState<string | undefined>(run ? activeStatus : undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!run) return;
    const id = setInterval(async () => {
      const r = await get(`/api/crawl-runs/${run}`, org);
      if (!r) return;
      setStatus(r.status);
      if (!["queued", "running"].includes(r.status)) { clearInterval(id); setRun(undefined); setFailed(r.status === "failed"); toast(r.status === "failed" ? t("crawlFailed") : t("crawlDone"), r.status === "failed" ? "error" : "ok"); router.refresh(); }
    }, 2000);
    return () => clearInterval(id);
  }, [run, org, router]);

  async function start() {
    setFailed(false);
    const r = await post(`/api/projects/${project}/crawl-runs`, org, {});
    if (r.ok) { setRun(r.data.id); setStatus("queued"); toast(t("crawlStarted")); } else { setFailed(true); toast(r.error ?? t("crawlFailed"), "error"); }
  }
  return (
    <div className="flex items-center gap-3" data-testid="crawl-button">
      <button className="btn" disabled={!!run || !!disabledReason} title={disabledReason} onClick={start}>{t("runCrawl")}</button>
      {disabledReason && <span className="max-w-xs text-xs text-[var(--muted)]">{disabledReason}</span>}
      {run && <span role="status" data-testid="crawl-status" className="text-sm text-[var(--muted)]">{t("crawling", { status: status ?? "queued" })}</span>}
      {failed && <span role="alert" className="text-sm text-[var(--danger)]">{t("crawlFailed")}</span>}
    </div>
  );
}
