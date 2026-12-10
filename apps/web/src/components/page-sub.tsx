import { getTranslations } from "next-intl/server";

/** One-line explanation under a page title (plan 3A layout polish). */
export async function PageSub({ k }: { k: string }) {
  const t = await getTranslations("pageSubs");
  return <p className="mt-1 text-sm text-[var(--muted)]" data-testid="page-sub">{t(k)}</p>;
}
