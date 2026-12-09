import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";

type Finding = { id: string; title: string; severity: string; status: string; url?: string };

export default async function SiteHealth({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ org?: string; project?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx(await searchParams);
  const t = await getTranslations("siteHealth");
  const ct = await getTranslations("common");

  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;

  const res = await apiGet<Finding[]>(`/api/projects/${project}/findings`, org);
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
              <th className="py-2 text-start">{t("finding")}</th>
              <th className="py-2 text-start">{t("severity")}</th>
              <th className="py-2 text-start">{t("status")}</th>
            </tr>
          </thead>
          <tbody>
            {res.data.map((f) => (
              <tr key={f.id} className="border-b border-[var(--border)]">
                <td className="py-2"><Link href={`/${locale}/findings/${f.id}?org=${org}`}>{f.title}</Link></td>
                <td className="py-2">{f.severity}</td>
                <td className="py-2">{f.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
