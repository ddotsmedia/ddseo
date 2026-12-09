import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { SampleBadge } from "@/components/sample-badge";

type Overview = {
  project: { name: string };
  isDemo: boolean;
  lastCrawl: { pages_crawled: number } | null;
  findings: { bySeverity: Record<string, number> };
  search: { days_with_data: number; clicks: number; impressions: number } | null;
  analytics: { channels: { channel: string; sessions: number; keyEvents: number }[] } | null;
  inspections: { verdicts: Record<string, number> } | null;
};

const dash = "—";

export default async function Overview({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ org?: string; project?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { org, project } = await resolveCtx(await searchParams);
  const t = await getTranslations("overview");
  const ct = await getTranslations("common");

  if (!org || !project) return <p className="text-[var(--muted)]">{t("body")}</p>;
  const res = await apiGet<Overview>(`/api/projects/${project}/overview`, org);
  if (!res.ok) return <p role="alert" className="text-red-600">{ct("apiUnavailable")}</p>;
  const o = res.data;
  const open = Object.values(o.findings.bySeverity).reduce((a, b) => a + b, 0);
  const ai = o.analytics?.channels.find((c) => c.channel === "ai_referral");

  return (
    <section className="grid gap-6">
      {o.isDemo && <SampleBadge />}
      <h1 className="text-2xl font-semibold">{o.project.name}</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label={t("findings")} value={String(open)} note="observed" />
        <Tile label={t("lastCrawl")} value={o.lastCrawl ? `${o.lastCrawl.pages_crawled} ${t("pagesCrawled")}` : dash} note="observed" />
        <Tile label={t("clicks")} value={o.search ? o.search.clicks.toLocaleString(locale) : dash} note={o.search ? `${o.search.days_with_data} days · connected` : t("none")} />
      </div>
      <div>
        <h2 className="font-medium">{t("analytics")}</h2>
        {o.analytics ? (
          <table className="mt-2 w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)]"><th className="py-2 text-start">{t("channel")}</th><th className="py-2 text-start">{t("sessions")}</th><th className="py-2 text-start">{t("keyEvents")}</th></tr></thead>
            <tbody>
              {o.analytics.channels.map((c) => (
                <tr key={c.channel} className="border-b border-[var(--border)]">
                  <td className="py-2">{c.channel === "ai_referral" ? t("aiReferral") : t("other")}</td>
                  <td className="py-2">{c.sessions.toLocaleString(locale)}</td>
                  <td className="py-2">{c.keyEvents.toLocaleString(locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-2 text-[var(--muted)]">{t("none")}</p>
        )}
        {ai && <p className="mt-2 text-xs text-[var(--muted)]">{t("infoClass")}: connected</p>}
      </div>
      <div>
        <h2 className="font-medium">{t("inspections")}</h2>
        {o.inspections ? (
          <ul className="mt-2 text-sm">
            {Object.entries(o.inspections.verdicts).map(([v, n]) => <li key={v}>{v}: {n}</li>)}
          </ul>
        ) : (
          <p className="mt-2 text-[var(--muted)]">{t("none")}</p>
        )}
      </div>
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded border border-[var(--border)] p-4">
      <div className="text-sm text-[var(--muted)]">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-xs text-[var(--muted)]">{note}</div>
    </div>
  );
}
