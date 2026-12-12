import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { Board, type BoardData } from "@/components/p2-board";

export default async function BoardPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [board, orgs, hooks] = await Promise.all([apiGet<BoardData>(`/api/projects/${project}/board`, org), getOrgs(), apiGet<{ id: string; kind: string; name: string; host: string }[]>("/api/integrations/endpoints", org)]);
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  return (
    <section className="grid gap-4">
      <PageHeader title={x("Actions board", "لوحة الإجراءات")} sub={x("Plan the work: drag cards between columns, set due dates, assign people and comment.", "خطّط للعمل: اسحب البطاقات بين الأعمدة وحدّد المواعيد وعيّن المسؤولين وعلّق.")} />
      {board.ok ? <Board org={org} project={project} locale={locale} data={board.data} canWrite={role !== "client_viewer"} hooks={hooks.ok ? hooks.data.filter((h) => h.kind === "webhook") : []} /> : <p role="alert" className="text-[var(--danger)]">{x("The board could not be loaded. Try again shortly.", "تعذر تحميل اللوحة. حاول مجددًا بعد قليل.")}</p>}
    </section>
  );
}
