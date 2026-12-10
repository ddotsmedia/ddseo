"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "./toast";

/** Simple / Expert switch. Remembered in a cookie (read by server-rendered pages). */
export function ModeToggle({ mode }: { mode: "simple" | "expert" }) {
  const t = useTranslations("easy");
  const router = useRouter();
  const set = (m: "simple" | "expert") => {
    if (m === mode) return;
    document.cookie = `ddseo_mode=${m}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
    toast(t("modeChanged"));
  };
  return (
    <div className="mode-toggle" role="group" aria-label={t("modeLabel")} data-testid="mode-toggle">
      <button type="button" aria-pressed={mode === "simple"} title={t("modeSimpleHint")} onClick={() => set("simple")}>{t("simple")}</button>
      <button type="button" aria-pressed={mode === "expert"} title={t("modeExpertHint")} onClick={() => set("expert")}>{t("expert")}</button>
    </div>
  );
}
