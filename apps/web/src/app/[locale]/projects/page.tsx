import { getTranslations, setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx, type Project } from "@/lib/api";
import { SampleBadge } from "@/components/sample-badge";
import { ProjectForm } from "./project-form";

export default async function Projects({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("projectsUi");
  const { org } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{t("empty")}</p>;
  const res = await apiGet<Project[]>("/api/projects", org);
  const list = res.ok ? res.data : [];
  return (
    <section>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {list.length === 0 ? <p className="mt-3 text-[var(--muted)]">{t("empty")}</p> : (
        <ul className="mt-3 grid gap-2">
          {list.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2">
              <div><div className="font-medium">{p.name}</div><div className="break-all text-sm text-[var(--muted)]">{p.root_url}</div></div>
              {p.is_demo && <SampleBadge />}
            </li>
          ))}
        </ul>
      )}
      <ProjectForm org={org} />
    </section>
  );
}
