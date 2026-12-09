import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";

type Finding = {
  id: string;
  title: string;
  status: string;
  info_class: string;
  evidence?: unknown;
  affected_urls?: string[];
};

export default async function FindingDetail({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ org?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { org } = await resolveCtx(await searchParams);
  const t = await getTranslations("findingDetail");
  const ct = await getTranslations("common");

  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Finding>(`/api/findings/${id}`, org);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;

  const f = res.data;
  return (
    <section>
      <h1 className="text-2xl font-semibold">{f.title}</h1>
      <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-[var(--muted)]">{t("status")}</dt>
        <dd>{f.status}</dd>
        <dt className="text-[var(--muted)]">{t("infoClass")}</dt>
        <dd>{f.info_class}</dd>
      </dl>
      <h2 className="mt-6 font-medium">{t("affectedUrls")}</h2>
      <ul className="mt-2 list-inside list-disc text-sm">
        {(f.affected_urls ?? []).map((u) => <li key={u} className="break-all">{u}</li>)}
      </ul>
      <h2 className="mt-6 font-medium">{t("evidence")}</h2>
      <pre className="mt-2 overflow-x-auto rounded border border-[var(--border)] p-3 text-xs">
        {JSON.stringify(f.evidence ?? null, null, 2)}
      </pre>
    </section>
  );
}
