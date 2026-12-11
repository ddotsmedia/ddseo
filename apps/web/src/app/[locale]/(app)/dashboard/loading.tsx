import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/skeleton";

/** Shown instantly while the server renders the page, so a click never looks dead. */
export default async function Loading() {
  const t = await getTranslations("stateUi");
  return <Skeleton rows={4} label={t("loading")} />;
}
