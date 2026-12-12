import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { EmptyNext } from "@/components/empty-next";
import { appPath } from "@/lib/paths";
import { RefreshQueue } from "./refresh-queue";
import { ActionRow, type ActionItem } from "./action-row";
import { PageSub } from "@/components/page-sub";

export default async function Actions({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("actions");
  const u = await getTranslations("actionsUi");
  const ct = await getTranslations("common");
  const en = await getTranslations("emptyNext");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<ActionItem[]>(`/api/projects/${project}/actions`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="actions" />
      {res.data.length === 0 ? <EmptyNext title={en("actionsTitle")} body={en("actionsBody")} cta={en("actionsCta")} href={appPath(locale, "/site-health")} /> : (
        <div className="card mt-4 overflow-x-auto p-0">
          <table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]">
              <th className="p-3 text-start">{t("title")}</th><th className="p-3 text-start">{t("priority")}</th><th className="p-3 text-start">{t("status")}</th><th className="p-3 text-start">{t("assignee")}</th><th className="p-3" />
            </tr></thead>
            <tbody>{res.data.map((a) => <ActionRow key={a.id} org={org} a={a} />)}</tbody>
          </table>
        </div>
      )}
      <RefreshQueue org={org} project={project} locale={locale} />
    </section>
  );
}
