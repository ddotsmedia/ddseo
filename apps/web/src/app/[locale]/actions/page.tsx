import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";

type Action = { id: string; title: string; priority_score: number; status: string; assignee_id?: string | null };

export default async function Actions({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ org?: string; project?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx(await searchParams);
  const t = await getTranslations("actions");
  const ct = await getTranslations("common");

  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Action[]>(`/api/projects/${project}/actions`, org);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;

  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {res.data.length === 0 ? (
        <p className="mt-4 text-[var(--muted)]">{ct("empty")}</p>
      ) : (
        <table className="mt-4 w-full text-start text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className="py-2 text-start">{t("title")}</th>
              <th className="py-2 text-start">{t("priority")}</th>
              <th className="py-2 text-start">{t("status")}</th>
              <th className="py-2 text-start">{t("assignee")}</th>
            </tr>
          </thead>
          <tbody>
            {res.data.map((a) => (
              <tr key={a.id} className="border-b border-[var(--border)]">
                <td className="py-2">{a.title}</td>
                <td className="py-2">{a.priority_score}</td>
                <td className="py-2">{a.status}</td>
                <td className="py-2">{a.assignee_id ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
