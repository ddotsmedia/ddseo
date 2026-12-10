"use client";
import { useTranslations } from "next-intl";
import { toast } from "./toast";

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useTranslations("easy");
  return (
    <button type="button" className="btn btn-ghost" onClick={async () => { try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { toast(t("toastError"), "error"); } }}>{label ?? t("copy")}</button>
  );
}
