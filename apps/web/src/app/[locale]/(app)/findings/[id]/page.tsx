import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { SeverityChip } from "@/components/chips";
import { CreateAction } from "./create-action";

type Finding = {
  id: string; project_id: string; rule_id: string; severity: string; state: string; template_key: string; affected_count: number;
  detection_confidence?: string | number; evidence?: { title?: string; recommendation?: string } & Record<string, unknown>;
  urls: { url: string; detail?: unknown }[];
};

export default async function FindingDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("findingDetail");
  const ct = await getTranslations("common");
  const h = await getTranslations("health");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Finding>(`/api/findings/${id}`, org);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;
  const f = res.data;
  const title = f.evidence?.title ?? f.rule_id;
  return (
    <section>
      <Link href={`/${locale}/site-health`} className="text-sm text-[var(--accent)]">← {t("title")}</Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1><SeverityChip severity={f.severity} />
      </div>
      <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-[var(--muted)]">{h("state")}</dt><dd>{f.state}</dd>
        <dt className="text-[var(--muted)]">{h("rule")}</dt><dd>{f.rule_id}</dd>
        <dt className="text-[var(--muted)]">{h("template")}</dt><dd>{f.template_key}</dd>
        <dt className="text-[var(--muted)]">{t("infoClass")}</dt><dd>observed</dd>
      </dl>
      {f.evidence?.recommendation && <p className="card mt-4 text-sm">{String(f.evidence.recommendation)}</p>}
      <div className="mt-4"><CreateAction org={org} project={f.project_id} findingId={f.id} title={String(title)} label={`+ ${ct("createAction")}`} /></div>
      <h2 className="mt-6 font-medium">{t("affectedUrls")} ({f.affected_count})</h2>
      <ul className="mt-2 list-inside list-disc text-sm">{f.urls.map((u) => <li key={u.url} className="break-all">{u.url}</li>)}</ul>
      <h2 className="mt-6 font-medium">{t("evidence")}</h2>
      <pre className="card mt-2 overflow-x-auto text-xs">{JSON.stringify(f.evidence ?? null, null, 2)}</pre>
    </section>
  );
}
