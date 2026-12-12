import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { RefreshButton } from "./refresh-button";
import { PageSub } from "@/components/page-sub";

type R = {
  available: boolean; snapshot: { observedAt: string } | null;
  summary?: { referringDomains: number; byKind: Record<string, number>; editorialShare: number | null };
  changes?: { new: string[]; lost: string[] } | null;
  anchors?: { links: number; counts: Record<string, number>; note: string | null };
  gap?: { competitorsCompared: string[]; domains: { domain: string; linksToCompetitors: string[] }[] } | null;
  risk?: { note: string; policyUrl: string } | null;
  topDomains?: { domain: string; backlinks: number; rank: number | null; kind: string }[];
};
const KIND: Record<string, [string, string]> = { editorial: ["Editorial", "تحريرية"], profile_or_platform: ["Profile or platform", "ملفات ومنصات"], nofollow_only: ["Nofollow only", "بلا متابعة فقط"], sponsored_only: ["Sponsored only", "مموَّلة فقط"], ugc_only: ["User-generated only", "من المستخدمين فقط"] };

export default async function Backlinks({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const res = await apiGet<R>(`/api/projects/${project}/backlinks`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const r = res.data;
  const n = (v: number) => v.toLocaleString(locale);
  return (
    <section className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{ar ? "الروابط الخلفية" : "Backlinks"}</h1><PageSub k="backlinks" />
        <p className="mt-1 text-sm text-[var(--muted)]">{ar ? "تقدير من فهرس المزوّد وهو غير مكتمل. روابط الملفات الشخصية والمنصات لا تُحسب تحريرية." : "An estimate from the provider's index, which is incomplete. Profile and platform links are not counted as editorial."}</p>
      </div>
      <RefreshButton org={org} project={project} ar={ar} available={r.available} />
      {r.snapshot === null || !r.summary ? <p className="text-sm text-[var(--muted)]">{ar ? "لا بيانات بعد." : "No data yet."}</p> : (<>
        <div className="card">
          <h2 className="mb-1 font-medium">{ar ? "المواقع المُحيلة" : "Referring domains"}: {n(r.summary.referringDomains)}</h2>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">{Object.entries(r.summary.byKind).map(([k, v]) => <li key={k} className="flex justify-between border-b border-[var(--border)] py-1"><span>{(KIND[k] ?? [k, k])[ar ? 1 : 0]}</span><b>{n(v)}</b></li>)}</ul>
          {r.changes && <p className="mt-2 text-sm">{ar ? "جديد" : "New"}: <b>{r.changes.new.length}</b> · {ar ? "مفقود" : "Lost"}: <b>{r.changes.lost.length}</b> <span className="text-[var(--muted)]">{ar ? "منذ اللقطة السابقة" : "since the previous snapshot"}</span></p>}
        </div>
        {r.risk && <p role="note" className="rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{r.risk.note} <a className="underline" href={r.risk.policyUrl} target="_blank" rel="noreferrer">Google</a></p>}
        <div className="card">
          <h2 className="mb-1 font-medium">{ar ? "نصوص الروابط" : "Anchor text"} ({r.anchors?.links ?? 0})</h2>
          <p className="text-sm text-[var(--muted)]">{Object.entries(r.anchors?.counts ?? {}).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
          {r.anchors?.note && <p className="mt-1 text-sm">{r.anchors.note}</p>}
        </div>
        {r.gap && (
          <div className="card">
            <h2 className="mb-1 font-medium">{ar ? "فجوة الروابط" : "Link gap"}</h2>
            <p className="mb-2 text-xs text-[var(--muted)]">{ar ? "مواقع تربط بمنافسيك (" : "Sites that link to your competitors ("}{r.gap.competitorsCompared.join(", ")}{ar ? ") ولا تربط بك." : ") but not to you."}</p>
            {r.gap.domains.length === 0 ? <p className="text-sm">{ar ? "لا فجوات." : "No gaps found."}</p> : <ul className="grid gap-0.5 text-sm">{r.gap.domains.slice(0, 40).map((g) => <li key={g.domain}>{g.domain} <span className="text-xs text-[var(--muted)]">← {g.linksToCompetitors.join(", ")}</span></li>)}</ul>}
          </div>
        )}
        <div className="card overflow-x-auto"><h2 className="mb-1 font-medium">{ar ? "أهم المواقع" : "Top referring domains"}</h2>
          <table className="w-full text-sm"><tbody>{(r.topDomains ?? []).map((d) => <tr key={d.domain} className="border-b border-[var(--border)]"><td className="py-1.5">{d.domain}</td><td>{n(d.backlinks)}</td><td className="text-xs text-[var(--muted)]">{(KIND[d.kind] ?? [d.kind, d.kind])[ar ? 1 : 0]}</td></tr>)}</tbody></table></div>
      </>)}
    </section>
  );
}
