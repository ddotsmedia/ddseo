"use client";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "./toast";

/** Overview actions: copy a read-only report link (30 days), turn links off, download the fix list for developers. */
export function ShareDownload({ org, project }: { org: string; project: string }) {
  const t = useTranslations("easy");
  const locale = useLocale();
  const fix = (format: string) => `/api/projects/${project}/fix-list?format=${format}&lang=${locale}`;
  const dl = async (format: "csv" | "html") => {
    // Fetch with the session and org header, then hand the file to the browser.
    const res = await fetch(fix(format), { credentials: "include", headers: { "x-org-id": org } });
    if (!res.ok) { toast(t("toastError"), "error"); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (format === "csv") { const a = document.createElement("a"); a.href = url; a.download = "ddseo-fix-list.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
    else { const w = window.open(url, "_blank"); if (!w) toast(t("toastError"), "error"); else setTimeout(() => w.print(), 600); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="share-download">
      <button type="button" className="btn btn-ghost" onClick={() => dl("csv")}>{t("downloadCsv")}</button>
      <button type="button" className="btn btn-ghost" onClick={() => dl("html")}>{t("downloadPdf")}</button>
    </div>
  );
}
