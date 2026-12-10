import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MODULES } from "@/lib/modules";
import { apiGet, getProjects, resolveCtx } from "@/lib/api";
import { DeleteAccount, WorkspaceRedeem } from "./no-workspace";
import { SiteBanner } from "./site-banner";
import { LocaleToggle, ProjectSwitcher, UserMenu } from "./shell-client";

export async function Shell({ locale, children }: { locale: string; children: ReactNode }) {
  const t = await getTranslations();
  // Independent calls run together; each has an 8 s cap (apiGet), so a hung API degrades instead of freezing the page.
  const [ctx, adminStatus] = await Promise.all([resolveCtx(), apiGet<{ admin: boolean }>("/api/account/status")]);
  const { org, project, noWorkspace } = ctx;
  const projects = org ? await getProjects(org) : null; // already fetched (and memoised) by resolveCtx
  const isAdmin = adminStatus.ok && adminStatus.data.admin;
  const degraded = !org && !noWorkspace; // orgs call failed or timed out: say so instead of showing dead-looking empty pages
  if (noWorkspace && !isAdmin) return <NoWorkspaceScreen locale={locale} t={t} />;
  const L = (p: string) => `/${locale}${p === "/" ? "" : p}`;
  const item = "block rounded-lg px-3 py-2 text-sm hover:bg-slate-100";
  const nav = (
    <nav className="grid gap-0.5">
      <Link className={item} href={L("/")}>{t("nav.overview")}</Link>
      <p className="mt-3 px-3 text-xs uppercase tracking-wide text-[var(--muted)]">{t("shell.modules")}</p>
      {MODULES.map((m) => (
        <Link key={m.slug} className={item} href={m.href ? L(m.href) : L(`/modules/${m.slug}`)} title={t("nav.geoTooltip")}>{t(`modules.${m.key}`)}</Link>
      ))}
      <p className="mt-3 px-3 text-xs uppercase tracking-wide text-[var(--muted)]">&nbsp;</p>
      <Link className={item} href={L("/actions")}>{t("nav.actions")}</Link>
      <Link className={item} href={L("/kpis")}>{locale === "ar" ? "الأهداف والنتائج" : "Goals & outcomes"}</Link>
      <Link className={item} href={L("/roadmap")}>{locale === "ar" ? "خارطة الطريق" : "Roadmap and checklist"}</Link>
      <Link className={item} href={L("/local")}>{locale === "ar" ? "السيو المحلي" : "Local SEO"}</Link>
      <Link className={item} href={L("/changes")}>{locale === "ar" ? "التغييرات" : "Changes"}</Link>
      <Link className={item} href={L("/experiments")}>{locale === "ar" ? "التجارب" : "Experiments"}</Link>
      <Link className={item} href={L("/content")}>{locale === "ar" ? "ذكاء المحتوى" : "Content intelligence"}</Link>
      <Link className={item} href={L("/reputation")}>{locale === "ar" ? "السمعة" : "Reputation"}</Link>
      <Link className={item} href={L("/rendering")}>{locale === "ar" ? "العرض والتسوق" : "Rendering and shopping"}</Link>
      <Link className={item} href={L("/logs")}>{locale === "ar" ? "سجلات الزواحف" : "Bot logs"}</Link>
      <Link className={item} href={L("/backlinks")}>{locale === "ar" ? "الروابط الخلفية" : "Backlinks"}</Link>
      <Link className={item} href={L("/prompt-research")}>{locale === "ar" ? "أبحاث الأسئلة" : "Prompt research"}</Link>
      <Link className={item} href={L("/ai-actions")}>{locale === "ar" ? "اقتراحات الذكاء الاصطناعي" : "AI suggestions"}</Link>
      <Link className={item} href={L("/analytics")}>{locale === "ar" ? "التحليلات الموحدة" : "Unified analytics"}</Link>
      <Link className={item} href={L("/behaviour")}>{locale === "ar" ? "سلوك الزوار" : "Visitor behaviour"}</Link>
      <Link className={item} href={L("/setup")}>{t("shell.setup")}</Link>
      <Link className={item} href={L("/projects")}>{t("shell.projects")}</Link>
      <Link className={item} href={L("/reports")}>{t("shell.reports")}</Link>
      <Link className={item} href={L("/licence")}>{t("shell.licence")}</Link>
      <Link className={item} href={L("/settings")}>{t("shell.settings")}</Link>
      {isAdmin && <><p className="mt-3 px-3 text-xs uppercase tracking-wide text-[var(--muted)]">{locale === "ar" ? "الإدارة" : "Admin"}</p><a className={item} href={process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}/${locale}/admin` : L("/admin")}>{locale === "ar" ? "لوحة الإدارة" : "Admin panel"}</a></>}
    </nav>
  );
  return (
    <div className="flex min-h-screen">
      {/* Sticky, full-height, scrolls on its own: page content can never push it out of view. */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 overflow-y-auto border-e border-[var(--border)] bg-[var(--surface)] p-3 md:block">
        <Link href={L("/")} className="mb-4 block px-3 py-2 text-lg font-semibold">DDSEO</Link>
        {nav}
      </aside>
      <div className="min-w-0 flex-1">
        <Suspense fallback={null}><SiteBanner locale={locale} /></Suspense>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 md:px-6">
          <details className="relative md:hidden">
            <summary className="btn btn-ghost cursor-pointer list-none" aria-label={t("shell.menu")}>☰</summary>
            <div className="absolute start-0 top-full z-30 mt-1 max-h-[80vh] w-64 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow">{nav}</div>
          </details>
          {org && projects?.ok && projects.data.length > 0
            ? <ProjectSwitcher org={org} current={project} projects={projects.data} label={t("shell.project")} />
            : <span className="text-sm text-[var(--muted)]">{degraded ? t("stateUi.apiSlow") : t("shell.noProjects")}</span>}
          <div className="ms-auto flex items-center gap-2">
            <LocaleToggle locale={locale} label={t("shell.language")} />
            <UserMenu locale={locale} label={t("shell.user")} signOut={t("shell.signOut")} />
          </div>
        </header>
        <main className="w-full min-w-0 max-w-[1280px] px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}

/** A signed-in account without a workspace: one clear screen, no sidebar links that would lead nowhere. */
async function NoWorkspaceScreen({ locale, t }: { locale: string; t: Awaited<ReturnType<typeof getTranslations>> }) {
  return (
    <div className="min-h-screen">
      <header className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 md:px-6">
        <span className="text-lg font-semibold">DDSEO</span>
        <div className="ms-auto flex items-center gap-2">
          <LocaleToggle locale={locale} label={t("shell.language")} />
          <UserMenu locale={locale} label={t("shell.user")} signOut={t("shell.signOut")} />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-10" data-testid="no-workspace">
        <h1 className="text-2xl font-semibold">{t("workspaceUi.title")}</h1>
        <p className="mb-5 mt-2 text-[var(--muted)]">{t("workspaceUi.body")}</p>
        <WorkspaceRedeem locale={locale} />
        <DeleteAccount locale={locale} />
      </main>
    </div>
  );
}
