import { getTranslations } from "next-intl/server";

/** Shown instantly while the server renders the page, so a click never looks dead. */
export default async function Loading() {
  const t = await getTranslations("stateUi");
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-10 text-[var(--muted)]" data-testid="page-loading">
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      <span>{t("loading")}</span>
    </div>
  );
}
