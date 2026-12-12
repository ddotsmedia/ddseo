import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet, resolveCtx } from "@/lib/api";
import { ArchiveProject, RenameForm } from "./project-settings";
import { lp } from "@/lib/paths";

export default async function ProjectSettings({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("projectsUi");
  const ct = await getTranslations("common");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{ct("empty")}</p>;
  const res = await apiGet<{ id: string; name: string; root_url: string; domain: string; archived_at: string | null }>(`/api/projects/${id}`, org);
  if (!res.ok) return <p role="alert" className="text-[var(--danger)]">{t("notFound")}</p>;
  const p = res.data;
  return (
    <section className="grid gap-4">
      <Link href={`${lp(locale)}/dashboard/projects`} className="text-sm text-[var(--accent)]">← {t("title")}</Link>
      <h1 className="text-2xl font-semibold">{p.name}</h1>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm"><dt className="text-[var(--muted)]">{t("domain")}</dt><dd className="break-all">{p.domain} · {p.root_url}</dd></dl>
      {p.archived_at ? <p className="card text-[var(--muted)]">{t("alreadyArchived")}</p> : (<><RenameForm org={org} project={p.id} name={p.name} /><ArchiveProject org={org} project={p.id} name={p.name} /></>)}
    </section>
  );
}
