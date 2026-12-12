import { getTranslations, setRequestLocale } from "next-intl/server";
import { MT } from "@/components/metric-tip";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { EmptyNext } from "@/components/empty-next";
import { appPath } from "@/lib/paths";
import { AddKeywords, CheckRanks } from "./keyword-forms";
import { KeywordImport, type ImportRow } from "./keyword-import";
import { PageSub } from "@/components/page-sub";

type Row = { set_name: string; text: string; lang: string; status: string | null; rank: number | null; url: string | null; observed_at: string | null; last_ok_at?: string | null; last_ok_rank?: number | null };
type Frac = { numerator: number; denominator: number };
type Insights = {
  keywordsTracked: number;
  clusters: { keywords: string[] }[];
  mapping: { keyword: string; targetUrl: string | null }[];
  cannibalisation: { query: string; pages: { page: string; impressions: number }[] }[];
  decay: { page: string; baseline: number; recent: number; vs: string }[];
  aeo: { questions: number; paaPresent: Frac; paaOwn: Frac; featuredSnippetPresent: Frac; featuredSnippetOwn: Frac; aiOverviewPresent: Frac; aiOverviewCitesOwn: Frac; paaQuestions: { question: string; seenIn: number }[] } | null;
  zeroClick: { query: string; impressions: number; ctr: number; features: string[] }[];
  topTenShare: { total: number; share: Record<string, number> | null } | null;
  competitors: { keywords: number; ownRanking: Frac; competitors: { domain: string; ranking: Frac; overlap: number; theyOnly: string[] }[] } | null;
  bofuGaps: { keyword: string; kind: string }[];
};

const frac = (f: Frac) => `${f.numerator} / ${f.denominator}`;

export default async function Keywords({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("keywordsUi");
  const ct = await getTranslations("common");
  const en = await getTranslations("emptyNext");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const [kw, ins, imp, orgs] = await Promise.all([apiGet<Row[]>(`/api/projects/${project}/keyword-sets`, org), apiGet<Insights>(`/api/projects/${project}/search-insights`, org), apiGet<ImportRow[]>(`/api/projects/${project}/keywords/imports`, org), getOrgs()]);
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  if (!kw.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;
  const i = ins.ok ? ins.data : null;
  const rankCell = (r: Row) => r.status === null ? t("notChecked") : r.status !== "ok" ? `${t("unavailable")}${r.last_ok_at ? ` · ${r.last_ok_rank === null || r.last_ok_rank === undefined ? "—" : `#${r.last_ok_rank}`} (${r.last_ok_at.slice(0, 10)})` : ""}` : r.rank === null ? t("outsideTop") : `#${r.rank}`;
  const empty = <p className="text-sm text-[var(--muted)]">{t("needsData")}</p>;

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="keywords" />
        <CheckRanks org={org} project={project} />
      </div>

      {kw.data.length === 0 ? <EmptyNext title={en("keywordsTitle")} body={en("keywordsBody")} cta={en("keywordsCta")} href={appPath(locale, "/keyword-lists")} /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start">{t("keyword")}</th><th className="p-3 text-start">{t("set")}</th><th className="p-3 text-start">{t("rank")}<MT k="rank" l={locale} /></th><th className="p-3 text-start">{t("page")}</th></tr></thead>
            <tbody>{kw.data.map((r) => (
              <tr key={`${r.set_name}-${r.text}`} className="border-b border-[var(--border)] last:border-0"><td className="p-3">{r.text}</td><td className="p-3">{r.set_name}</td><td className="p-3">{rankCell(r)}</td><td className="break-all p-3">{r.url ?? "—"}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <KeywordImport org={org} project={project} canWrite={canWrite} imports={imp.ok ? imp.data : []} />
      <AddKeywords org={org} project={project} />

      <div id="aeo" className="card">
        <h2 className="mb-2 font-medium">{t("aeoTitle")}</h2>
        {i?.aeo ? (
          <>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {([["paaPresent", i.aeo.paaPresent], ["paaOwn", i.aeo.paaOwn], ["featuredSnippetPresent", i.aeo.featuredSnippetPresent], ["featuredSnippetOwn", i.aeo.featuredSnippetOwn], ["aiOverviewPresent", i.aeo.aiOverviewPresent], ["aiOverviewCitesOwn", i.aeo.aiOverviewCitesOwn]] as const).map(([k, f]) => (
                <li key={k} className="flex justify-between border-b border-[var(--border)] py-1.5"><span>{t(k)}</span><span className="font-medium">{frac(f)}</span></li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-[var(--muted)]">{t("aeoNote")}</p>
          </>
        ) : empty}
      </div>

      <div className="card">
        <h2 className="mb-2 font-medium">{t("zeroClick")}</h2>
        {i && i.zeroClick.length > 0 ? (
          <ul className="grid gap-1 text-sm">{i.zeroClick.map((z) => <li key={z.query} className="flex justify-between gap-3 border-b border-[var(--border)] py-1.5"><span>{z.query}</span><span className="text-[var(--muted)]">{z.impressions.toLocaleString(locale)} · {(z.ctr * 100).toFixed(1)}% · {z.features.join(", ")}</span></li>)}</ul>
        ) : empty}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-medium">{t("cannibalisation")}</h2>
          {i && i.cannibalisation.length > 0 ? (
            <ul className="grid gap-2 text-sm">{i.cannibalisation.map((c) => <li key={c.query}><div className="font-medium">{c.query}</div>{c.pages.map((p) => <div key={p.page} className="break-all text-[var(--muted)]">{p.page} · {p.impressions.toLocaleString(locale)}</div>)}</li>)}</ul>
          ) : empty}
        </div>
        <div className="card">
          <h2 className="mb-2 font-medium">{t("decay")}</h2>
          {i && i.decay.length > 0 ? (
            <ul className="grid gap-1 text-sm">{i.decay.map((p) => <li key={p.page} className="flex justify-between gap-3 border-b border-[var(--border)] py-1.5"><span className="break-all">{p.page}</span><span className="shrink-0 text-[var(--muted)]">{Math.round(p.recent)} / {Math.round(p.baseline)} ({p.vs})</span></li>)}</ul>
          ) : empty}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-medium">{t("clusters")}</h2>
          {i && i.clusters.length > 0 ? <ul className="grid gap-1 text-sm">{i.clusters.map((c, n) => <li key={n}>{c.keywords.join(" · ")}</li>)}</ul> : empty}
        </div>
        <div className="card">
          <h2 className="mb-2 font-medium">{t("share")}</h2>
          {i?.topTenShare?.share ? <ul className="grid gap-1 text-sm">{Object.entries(i.topTenShare.share).map(([k, v]) => <li key={k} className="flex justify-between border-b border-[var(--border)] py-1.5"><span>{k}</span><span>{(v * 100).toFixed(0)}%</span></li>)}</ul> : empty}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-medium">{t("competitors")}</h2>
          {i?.competitors ? (
            <ul className="grid gap-1 text-sm">
              <li className="flex justify-between border-b border-[var(--border)] py-1.5"><span>{t("you")}</span><span className="font-medium">{frac(i.competitors.ownRanking)}</span></li>
              {i.competitors.competitors.map((c) => <li key={c.domain} className="flex justify-between gap-3 border-b border-[var(--border)] py-1.5"><span>{c.domain}</span><span className="text-[var(--muted)]">{frac(c.ranking)} · {t("overlap")} {c.overlap}</span></li>)}
            </ul>
          ) : empty}
        </div>
        <div className="card">
          <h2 className="mb-2 font-medium">{t("bofu")}</h2>
          {i && i.bofuGaps.length > 0 ? <ul className="grid gap-1 text-sm">{i.bofuGaps.map((g) => <li key={g.keyword} className="flex justify-between border-b border-[var(--border)] py-1.5"><span>{g.keyword}</span><span className="text-[var(--muted)]">{g.kind}</span></li>)}</ul> : empty}
        </div>
      </div>
    </section>
  );
}
