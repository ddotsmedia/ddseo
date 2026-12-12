import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { getMode } from "@/lib/mode";
import { SeverityChip } from "@/components/chips";
import { CopyButton } from "@/components/copy-button";
import { InfoTip } from "@/components/info-tip";
import { PrintButton } from "@/components/print-button";
import { CreateAction } from "./create-action";
import { RecheckButton } from "./recheck-button";
import { lp } from "@/lib/paths";

type Finding = {
  verification?: { checkedAt: string; before: number | null; after: number | null } | null;
  id: string; project_id: string; rule_id: string; severity: string; state: string; template_key: string; affected_count: number;
  detection_confidence?: string | number; evidence?: { title?: string; recommendation?: string } & Record<string, unknown>;
  urls: { url: string; detail?: unknown }[];
};
type Guide = { guide: { what: string; why: string; steps: string[]; snippet?: string; wp?: string; shopify?: string; effort: string; pageLocal: boolean; generic: boolean } };

export default async function FindingDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("findingDetail");
  const ct = await getTranslations("common");
  const h = await getTranslations("health");
  const e = await getTranslations("easy");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const [res, gres, mode] = await Promise.all([apiGet<Finding>(`/api/findings/${id}`, org), apiGet<Guide>(`/api/findings/${id}/guide?lang=${locale}`, org), getMode()]);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  const f = res.data;
  const g = gres.ok ? gres.data.guide : null;
  const expert = mode === "expert";
  const title = f.evidence?.title ?? f.rule_id;
  const closed = f.state === "resolved" || f.state === "dismissed";
  return (
    <section className="grid gap-5">
      <Link href={`${lp(locale)}/dashboard/site-health`} className="text-sm text-[var(--accent)]">← {t("title")}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1><SeverityChip severity={f.severity} />
        {closed && <span className="chip chip-pass">{f.state}</span>}
      </div>
      {g ? (
        <div className="grid gap-4" data-testid="finding-guide">
          <div className="card"><h2 className="font-medium">{e("guideWhat")}</h2><p className="mt-1 text-sm">{g.what}</p></div>
          <div className="card"><h2 className="font-medium">{e("guideWhy")}</h2><p className="mt-1 text-sm">{g.why}</p></div>
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{e("guideHow")}</h2><CopyButton label={e("copyAll")} text={g.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")} /></div>
            <ol className="mt-2 list-decimal ps-5 text-sm leading-relaxed">{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            {g.generic && <p className="mt-2 text-xs text-[var(--muted)]">{e("guideGeneric")}</p>}
            {g.snippet && (
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[var(--muted)]">{e("guideCode")}</span><CopyButton text={g.snippet} /></div>
                <pre className="guide-code">{g.snippet}</pre>
              </div>
            )}
            {(g.wp || g.shopify) && (
              <ul className="mt-3 grid gap-1 text-sm">
                {g.wp && <li><b>{e("guideWp")}:</b> {g.wp}</li>}
                {g.shopify && <li><b>{e("guideShopify")}:</b> {g.shopify}</li>}
              </ul>
            )}
          </div>
        </div>
      ) : f.evidence?.recommendation && <p className="card text-sm">{String(f.evidence.recommendation)}</p>}
      <div className="card" data-testid="before-after">
        <h2 className="font-medium">{e("beforeAfter")}<InfoTip text={e("tipBeforeAfter")} label={e("helpMetric")} /></h2>
        {f.verification ? (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 text-center">
              <div><div className="text-xs text-[var(--muted)]">{e("beforeLabel")}</div><div className="text-2xl font-semibold">{f.verification.before ?? e("unknownValue")}</div></div>
              <div><div className="text-xs text-[var(--muted)]">{e("afterLabel")}</div><div className="text-2xl font-semibold">{f.verification.after ?? e("unknownValue")}</div></div>
            </div>
            <p className="mt-2 text-xs text-[var(--muted)]">{e("verifiedOn", { date: new Date(f.verification.checkedAt).toLocaleDateString(locale) })}</p>
          </>
        ) : <p className="mt-2 text-sm text-[var(--muted)]">{e("beforeAfterNone")}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <RecheckButton org={org} findingId={f.id} pageLocal={g?.pageLocal ?? false} disabled={closed} />
        <CreateAction org={org} project={f.project_id} findingId={f.id} title={String(title)} label={`+ ${ct("createAction")}`} />
        <PrintButton label={e("printPdf")} />
      </div>
      {expert && (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-[var(--muted)]">{h("state")}</dt><dd>{f.state}</dd>
          <dt className="text-[var(--muted)]">{h("rule")}</dt><dd>{f.rule_id}</dd>
          <dt className="text-[var(--muted)]">{h("template")}</dt><dd>{f.template_key}</dd>
          <dt className="text-[var(--muted)]">{t("infoClass")}</dt><dd>observed</dd>
        </dl>
      )}
      <div>
        <h2 className="font-medium">{t("affectedUrls")} ({f.affected_count})</h2>
        {f.urls.length === 0 ? <p className="mt-2 text-sm text-[var(--muted)]">{e("noIssues")}</p> : <ul className="mt-2 list-inside list-disc text-sm">{f.urls.slice(0, expert ? 500 : 25).map((u) => <li key={u.url} className="break-all" dir="ltr">{u.url}</li>)}</ul>}
      </div>
      {expert && <div><h2 className="font-medium">{t("evidence")}</h2><pre className="card mt-2 overflow-x-auto text-xs">{JSON.stringify(f.evidence ?? null, null, 2)}</pre></div>}
    </section>
  );
}
