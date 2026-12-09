import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MODULES } from "@/lib/modules";
import { apiGet, resolveCtx, type Project } from "@/lib/api";
import { LocaleToggle, ProjectSwitcher, UserMenu } from "./shell-client";

export async function Shell({ locale, children }: { locale: string; children: ReactNode }) {
  const t = await getTranslations();
  const { org, project } = await resolveCtx();
  const projects = org ? await apiGet<Project[]>("/api/projects", org) : null;
  const L = (p: string) => `/${locale}${p === "/" ? "" : p}`;
  const item = "block rounded-lg px-3 py-2 text-sm hover:bg-slate-100";
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-e border-[var(--border)] bg-[var(--surface)] p-3 md:block">
        <Link href={L("/")} className="mb-4 block px-3 py-2 text-lg font-semibold">DDSEO</Link>
        <nav className="grid gap-0.5">
          <Link className={item} href={L("/")}>{t("nav.overview")}</Link>
          <p className="mt-3 px-3 text-xs uppercase tracking-wide text-[var(--muted)]">{t("shell.modules")}</p>
          {MODULES.map((m) => (
            <Link key={m.slug} className={item} href={m.href ? L(m.href) : L(`/modules/${m.slug}`)} title={t("nav.geoTooltip")}>{t(`modules.${m.key}`)}</Link>
          ))}
          <p className="mt-3 px-3 text-xs uppercase tracking-wide text-[var(--muted)]">&nbsp;</p>
          <Link className={item} href={L("/actions")}>{t("nav.actions")}</Link>
          <Link className={item} href={L("/setup")}>{t("shell.setup")}</Link>
          <Link className={item} href={L("/projects")}>{t("shell.projects")}</Link>
          <Link className={item} href={L("/reports")}>{t("shell.reports")}</Link>
          <Link className={item} href={L("/settings")}>{t("shell.settings")}</Link>
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-2.5">
          {org && projects?.ok && projects.data.length > 0
            ? <ProjectSwitcher org={org} current={project} projects={projects.data} label={t("shell.project")} />
            : <span className="text-sm text-[var(--muted)]">{t("shell.noProjects")}</span>}
          <div className="ms-auto flex items-center gap-2">
            <LocaleToggle locale={locale} label={t("shell.language")} />
            <UserMenu locale={locale} label={t("shell.user")} signOut={t("shell.signOut")} />
          </div>
        </header>
        <main className="w-full max-w-[1280px] px-6 py-6">{children}</main>
      </div>
    </div>
  );
}
