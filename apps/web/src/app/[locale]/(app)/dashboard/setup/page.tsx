import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { StatusChip } from "@/components/chips";
import { ConfirmButton } from "./confirm-button";

type Item = { key: string; kind: "connected" | "observed" | "owner"; state: string; at?: string | null; detail?: string | number | null };
type Setup = { items: Item[]; trafficDrop: { previous: number; recent: number } | null };
const OWNER = new Set(["manual_actions", "security_issues", "sitemap_submitted"]);

export default async function SetupPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("setupUi");
  const ct = await getTranslations("common");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Setup>(`/api/projects/${project}/setup`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  const kind = (s: string) => (s === "done" || s === "confirmed" ? "pass" : s === "todo" ? "fail" : "unknown") as "pass" | "fail" | "unknown";
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("intro")}</p>
      {res.data.trafficDrop && (
        <p role="alert" className="card mt-4 border-[var(--warn)] text-sm">{t("drop", { previous: res.data.trafficDrop.previous.toLocaleString(locale), recent: res.data.trafficDrop.recent.toLocaleString(locale) })}</p>
      )}
      <ul className="mt-4 grid gap-3">
        {res.data.items.map((i) => (
          <li key={i.key} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-medium">{t(`items.${i.key}.label`)}</div>
              <div className="text-sm text-[var(--muted)]">{t(`items.${i.key}.help`)}</div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {t(`source.${i.kind}`)}
                {i.at ? ` · ${t("confirmedOn", { date: new Date(i.at).toLocaleDateString(locale) })}` : ""}
                {i.detail != null && i.detail !== "" ? ` · ${i.detail}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {OWNER.has(i.key) && i.state !== "confirmed" && <ConfirmButton org={org} project={project} item={i.key} label={t("confirm")} />}
              <StatusChip kind={kind(i.state)} label={t(`state.${i.state}`)} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
