import { getTranslations } from "next-intl/server";

// Shown on any screen whose data is demo (is_demo = true). Static badge for now; wired per-record in S3.
export async function SampleBadge() {
  const t = await getTranslations("common");
  return (
    <span className="mb-4 inline-block rounded border border-[var(--warn)] px-2 py-0.5 text-xs text-[var(--warn)]">
      {t("sampleData")}
    </span>
  );
}
