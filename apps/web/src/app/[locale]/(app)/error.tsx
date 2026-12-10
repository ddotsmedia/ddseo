"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { isChunkError, reloadOnce } from "@/components/chunk-reload";

/** Error boundary for every app page: a failed render shows a message and a retry button instead of a blank page. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("stateUi");
  useEffect(() => { if (isChunkError(error)) reloadOnce(); }, [error]);
  return (
    <div role="alert" className="card max-w-lg" data-testid="page-error">
      <h1 className="text-lg font-semibold">{t("errorTitle")}</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">{t("errorBody")}</p>
      <button className="btn mt-4" onClick={() => reset()}>{t("retry")}</button>
    </div>
  );
}
