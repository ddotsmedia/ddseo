import { getTranslations, setRequestLocale } from "next-intl/server";
import { MT } from "@/components/metric-tip";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { EmptyNext } from "@/components/empty-next";
import { appPath } from "@/lib/paths";
import { SeverityChip } from "@/components/chips";
import { PageSub } from "@/components/page-sub";
import { lp } from "@/lib/paths";

type Finding = { id: string; rule_id: string; severity: string; template_key: string; affected_count: number; state: string; title: string | null };
type SP = { severity?: string; rule?: string; template?: string; q?: string; page?: string };
const PAGE = 15;

export default async function SiteHealth({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SP> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("siteHealth");
  const h = await getTranslations("health");
  const ct = await getTranslations("common");
  const en = await getTranslations("emptyNext");
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<Finding[]>(`/api/projects/${project}/findings`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ct("apiUnavailable")}</p>;

  const all = res.data;
  const uniq = (k: "rule_id" | "template_key") => [...new Set(all.map((f) => f[k]))].sort();
  const q = sp.q?.toLowerCase().trim();
  const rows = all.filter((f) => (!sp.severity || f.severity === sp.severity) && (!sp.rule || f.rule_id === sp.rule) && (!sp.template || f.template_key === sp.template) &&
    (!q || `${f.title ?? ""} ${f.rule_id} ${f.template_key}`.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const slice = rows.slice((page - 1) * PAGE, page * PAGE);
  const link = (p: number) => { const u = new URLSearchParams(Object.entries({ ...sp, page: String(p) }).filter(([, v]) => v) as [string, string][]); return `${lp(locale)}/dashboard/site-health?${u}`; };

  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="siteHealth" />
      <form className="card mt-4 flex flex-wrap items-end gap-3" action={`${lp(locale)}/dashboard/site-health`}>
        <input name="q" defaultValue={sp.q} placeholder={h("search")} aria-label={h("search")} className="input min-w-48 flex-1" />
        <select name="severity" defaultValue={sp.severity ?? ""} className="input" aria-label={t("severity")}>
          <option value="">{h("allSeverities")}</option>{["critical", "high", "medium", "low"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="rule" defaultValue={sp.rule ?? ""} className="input max-w-52" aria-label={h("rule")}>
          <option value="">{h("allRules")}</option>{uniq("rule_id").map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="template" defaultValue={sp.template ?? ""} className="input max-w-44" aria-label={h("template")}>
          <option value="">{h("allTemplates")}</option>{uniq("template_key").map((s) => <option key={s}>{s}</option>)}
        </select>
        <button className="btn">{h("filter")}</button>
      </form>
      {slice.length === 0 ? (
        all.length === 0 ? <EmptyNext title={en("siteTitle")} body={en("siteBody")} cta={en("siteCta")} href={appPath(locale, "/")} /> : <p className="card mt-4 text-[var(--muted)]">{h("noMatches")}</p>
      ) : (
        <div className="card mt-4 overflow-x-auto p-0">
          <table className="w-full text-start text-sm">
            <thead><tr className="border-b border-[var(--border)] text-[var(--muted)]">
              <th className="p-3 text-start">{t("finding")}</th><th className="p-3 text-start">{t("severity")}<MT k="severity" l={locale} /></th><th className="p-3 text-start">{h("rule")}</th><th className="p-3 text-start">{h("template")}</th><th className="p-3 text-start">{h("affected")}<MT k="affected_pages" l={locale} /></th>
            </tr></thead>
            <tbody>
              {slice.map((f) => (
                <tr key={f.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="p-3"><Link className="text-[var(--accent)]" href={`${lp(locale)}/dashboard/findings/${f.id}`}>{f.title ?? f.rule_id}</Link></td>
                  <td className="p-3"><SeverityChip severity={f.severity} /></td>
                  <td className="p-3">{f.rule_id}</td><td className="p-3">{f.template_key}</td><td className="p-3">{f.affected_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-3 flex items-center gap-3 text-sm">
        {page > 1 && <Link className="btn btn-ghost" href={link(page - 1)}>{h("prev")}</Link>}
        <span className="text-[var(--muted)]">{h("page", { page, pages })}</span>
        {page < pages && <Link className="btn btn-ghost" href={link(page + 1)}>{h("next")}</Link>}
      </div>
    </section>
  );
}
