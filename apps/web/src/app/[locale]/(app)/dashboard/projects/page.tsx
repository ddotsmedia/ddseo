import { getTranslations, setRequestLocale } from "next-intl/server";
import { getProjects, resolveCtx } from "@/lib/api";
import { SampleBadge } from "@/components/sample-badge";
import Link from "next/link";
import { ProjectForm } from "./project-form";
import { OpenProject } from "./open-button";
import { PageSub } from "@/components/page-sub";
import { lp } from "@/lib/paths";

export default async function Projects({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("projectsUi");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{t("empty")}</p>;
  const res = await getProjects(org);
  const list = res.ok ? res.data : [];
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1><PageSub k="projects" />
      {list.length === 0 ? <p className="mt-3 text-[var(--muted)]">{t("empty")}</p> : (
        <ul className="mt-3 grid gap-2">
          {list.map((p) => (
            <li key={p.id} className="card flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-56"><div className="break-words font-medium">{p.name}</div><div className="break-all text-sm text-[var(--muted)]">{p.root_url}</div></div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {p.is_demo && <SampleBadge />}
                <OpenProject org={org} project={p.id} label={t("select")} />
                <Link className="btn btn-ghost" href={`${lp(locale)}/dashboard/projects/${p.id}`}>{t("settings")}</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ProjectForm org={org} />
    </section>
  );
}
