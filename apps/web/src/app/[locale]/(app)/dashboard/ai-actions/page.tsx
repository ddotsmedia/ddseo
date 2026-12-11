import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { AiTools } from "./tools";

type Out = { kind: string; subject: string | null; output: unknown }[];

export default async function AiActions({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const past = await apiGet<Out>(`/api/projects/${project}/ai/outputs`, org);
  const per = await apiGet<{ series: never[] | null }>(`/api/projects/${project}/ai/perception`, org);
  const rows = past.ok ? past.data : [];
  const lt = rows.find((r) => r.kind === "long_tail"), sa = rows.find((r) => r.kind === "serp_angles");
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{ar ? "اقتراحات الذكاء الاصطناعي" : "AI suggestions"}</h1>
      <AiTools perception={per.ok ? per.data.series : null} org={org} project={project} ar={ar} initial={{ groups: (lt?.output as never) ?? null, keyword: sa?.subject ?? null, angles: (sa?.output as never) ?? null }} />
    </section>
  );
}
