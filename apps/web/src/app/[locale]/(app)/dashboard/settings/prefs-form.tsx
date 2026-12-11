"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "@/components/toast";

/** Weekly "Your SEO this week" email on/off. The email is written in the language the app is in when you save. */
export function PrefsForm() {
  const t = useTranslations("easy");
  const locale = useLocale();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { fetch("/api/account/prefs", { credentials: "include" }).then((r) => r.json()).then((p) => setOn(!!p.weeklyEmail)).catch(() => setOn(true)); }, []);
  async function change(v: boolean) {
    setOn(v);
    const r = await fetch("/api/account/prefs", { method: "PUT", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ weeklyEmail: v, locale }) }).catch(() => null);
    if (r?.ok) toast(t("saved")); else { setOn(!v); toast(t("saveFail"), "error"); }
  }
  return (
    <section className="card mt-6 max-w-xl" data-testid="prefs-form">
      <h2 className="font-medium">{t("prefsTitle")}</h2>
      <label className="mt-3 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={on ?? true} disabled={on === null} onChange={(e) => change(e.target.checked)} />
        <span>{t("weeklyLabel")}</span>
      </label>
    </section>
  );
}
