import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MODULES } from "@/lib/modules";
import { apiGet, getOrgs, getProjects, resolveCtx } from "@/lib/api";
import { HelpLink, OrgSwitcher } from "./p1-misc";
import { AutoWorkspace, DeleteAccount } from "./no-workspace";
import { SiteBanner } from "./site-banner";
import { LocaleToggle, ProjectSwitcher, UserMenu } from "./shell-client";
import { ModuleTabs, SideNav, type NavGroup } from "./nav";
import { tabGroups } from "@/lib/nav-config";
import { getMode } from "@/lib/mode";
import { ModeToggle } from "./mode-toggle";
import { CommandPalette, PaletteButton } from "./command-palette";
import { Toaster } from "./toast";
import { PwaRegister, TableCsv } from "./p2-misc";
import { BottomNav } from "./bottom-nav";
import { Tour } from "./tour";
import { Breadcrumbs } from "./breadcrumbs";
import { ModuleHint, type Hint } from "./module-hint";
import { PlanBanner } from "./plan-banner";
import { appPath, lp, stripDash } from "@/lib/paths";

export async function Shell({ locale, children }: { locale: string; children: ReactNode }) {
  const t = await getTranslations();
  const mode = await getMode();
  // Independent calls run together; each has an 8 s cap (apiGet), so a hung API degrades instead of freezing the page.
  const [ctx, adminStatus] = await Promise.all([resolveCtx(), apiGet<{ admin: boolean }>("/api/account/status")]);
  const { org, project, noWorkspace } = ctx;
  const orgsRes = await getOrgs();
  const projects = org ? await getProjects(org) : null; // already fetched (and memoised) by resolveCtx
  const isAdmin = adminStatus.ok && adminStatus.data.admin;
  const degraded = !org && !noWorkspace; // orgs call failed or timed out: say so instead of showing dead-looking empty pages
  if (noWorkspace && !isAdmin) return <NoWorkspaceScreen locale={locale} t={t} />;
  const L = (p: string) => appPath(locale, p);
  const ar = locale === "ar";
  const x = (en: string, a: string) => (ar ? a : en);
  const groups: NavGroup[] = [
    { items: [{ href: L("/"), label: t("nav.overview") }] },
    { title: t("shell.modules"), items: MODULES.map((m) => ({ href: m.href ? L(m.href) : L(`/modules/${m.slug}`), label: t(`modules.${m.key}`), title: m.slug === "geo" ? t("nav.geoTooltip") : undefined })) },
    { title: x("Work", "العمل"), items: [
      { href: L("/actions"), label: t("nav.actions") }, { href: L("/kpis"), label: x("Goals & outcomes", "الأهداف والنتائج") }, { href: L("/roadmap"), label: x("Roadmap and checklist", "خارطة الطريق") },
      { href: L("/board"), label: x("Actions board", "لوحة الإجراءات") }, { href: L("/experiments"), label: x("Experiments", "التجارب") }, { href: L("/reports"), label: t("shell.reports") }] },
    { title: t("shell.settings"), items: [
      { href: L("/settings"), label: t("shell.settings") }, { href: L("/projects"), label: t("shell.projects") }, { href: L("/setup"), label: t("shell.setup") }, { href: L("/team"), label: x("Team", "الفريق") }, { href: L("/agency"), label: x("Agency", "الوكالة") }, { href: L("/agency-issues"), label: x("Cross-client issues", "مشكلات مشتركة بين العملاء") }, { href: L("/integrations"), label: x("Integrations", "التكاملات") }, { href: L("/referral"), label: x("Invite a company", "ادعُ شركة") }, { href: L("/plan"), label: t("shell.plan") }] },
    ...(isAdmin ? [{ title: x("Admin", "الإدارة"), items: [{ href: process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}${lp(locale)}/admin` : `${lp(locale)}/admin`, label: x("Admin panel", "لوحة الإدارة"), external: true }] }] : []),
  ];
  const nav = <SideNav groups={groups} locale={locale} />;
  const tabs = tabGroups(locale);
  const seen = new Set<string>();
  const palettePages = [...groups.flatMap((g) => g.items.filter((i) => !i.external)), ...tabs.flatMap((g) => g.tabs.map((x) => ({ href: L(x.href), label: x.label }))), { href: L("/guide"), label: t("easy.guideTitle") }, { href: L("/fixes"), label: x("Speed and duplicate fixes", "إصلاحات السرعة والتكرار") }, { href: L("/search-console-reports"), label: x("Search Console reports", "تقارير Search Console") }, { href: L("/licence"), label: x("Licence", "الترخيص") }, { href: L("/redirects"), label: x("Redirects", "التحويلات") }]
    .filter((p) => (seen.has(p.href) ? false : (seen.add(p.href), true))).map((p) => ({ href: p.href, label: p.label }));
  // Breadcrumb labels: every sidebar page and module tab, keyed by path (no locale).
  const crumbLabels: Record<string, string> = {};
  for (const g of groups) for (const i of g.items) if (!i.external) crumbLabels[stripDash(i.href)] = i.label;
  for (const g of tabs) for (const x of g.tabs) crumbLabels[x.href] = x.label;
  crumbLabels["/onboarding"] = t("onboard.crumb"); crumbLabels["/guide"] = t("easy.guideTitle");
  const hintKeys = ["keywords", "backlinks", "geo", "site-health", "local", "content", "analytics", "reports", "actions"] as const;
  const hints: Record<string, Hint> = Object.fromEntries(hintKeys.map((k) => [k, { title: t(`hints.${k}.title`), body: t(`hints.${k}.body`), href: t(`hints.${k}.href`), cta: t(`hints.${k}.cta`) }]));
  return (
    <div className="flex min-h-screen">
      {/* Sticky, full-height, scrolls on its own: page content can never push it out of view. */}
      <aside className="app-sidebar sticky top-0 hidden h-screen w-60 shrink-0 overflow-y-auto p-3 md:block">
        <Link href={L("/")} className="brand mb-4 block px-3 py-2 text-lg">DDSEO</Link>
        {nav}
      </aside>
      <div className="min-w-0 flex-1">
        <Suspense fallback={null}><SiteBanner locale={locale} /></Suspense>
        {org && <Suspense fallback={null}><PlanBanner org={org} locale={locale} /></Suspense>}
        <header className="app-topbar sticky top-0 z-20 flex flex-wrap items-center gap-2 px-4 py-2.5 md:gap-3 md:px-6">
          <details className="relative md:hidden">
            <summary className="btn btn-ghost cursor-pointer list-none" aria-label={t("shell.menu")}>☰</summary>
            <div className="app-sidebar absolute start-0 top-full z-30 mt-1 max-h-[80vh] w-64 overflow-y-auto rounded-xl p-2 shadow-lg">{nav}</div>
          </details>
          {orgsRes.ok && <OrgSwitcher orgs={orgsRes.data} current={org} label={x("Workspace", "مساحة العمل")} locale={locale} />}
          {org && projects?.ok && projects.data.length > 0
            ? <ProjectSwitcher org={org} current={project} projects={projects.data} label={t("shell.project")} />
            : <select aria-label={t("shell.project")} className="input max-w-[16rem]" disabled><option>{degraded ? t("stateUi.apiSlow") : t("shell.noProjects")}</option></select>}
          <div className="ms-auto flex items-center gap-2">
            <PaletteButton label={t("easy.searchButton")} />
            <ModeToggle mode={mode} />
            <HelpLink locale={locale} label={t("easy.helpLink")} />
            <LocaleToggle locale={locale} label={t("shell.language")} />
            <UserMenu locale={locale} label={t("shell.user")} signOut={t("shell.signOut")} />
          </div>
        </header>
        <main className="app-main-pad w-full min-w-0 max-w-[1280px] px-4 py-6 md:px-6"><Breadcrumbs locale={locale} labels={crumbLabels} home={t("nav.overview")} /><ModuleTabs groups={tabs} locale={locale} hidden={mode === "simple"} /><ModuleHint hints={hints} locale={locale} close={t("hints.close")} />{children}</main>
        <CommandPalette locale={locale} pages={palettePages} projects={projects?.ok ? projects.data.map((p) => ({ id: p.id, name: p.name })) : []} org={org} project={project} />
        <BottomNav locale={locale} label={x("Main", "رئيسي")} searchLabel={t("easy.searchButton")} items={[{ href: "/", label: x("Today", "اليوم") }, { href: "/site-health", label: x("Health", "الصحة") }, { href: "/actions", label: x("Actions", "الإجراءات") }, { href: "/reports", label: t("shell.reports") }]} />
        <Tour locale={locale} />
        <Toaster />
        <TableCsv locale={locale} />
        <PwaRegister />
      </div>
    </div>
  );
}

/** A signed-in account without a workspace: one clear screen, no sidebar links that would lead nowhere. */
async function NoWorkspaceScreen({ locale, t }: { locale: string; t: Awaited<ReturnType<typeof getTranslations>> }) {
  return (
    <div className="min-h-screen">
      <header className="app-topbar flex items-center gap-3 px-4 py-2.5 md:px-6">
        <span className="brand text-lg">DDSEO</span>
        <div className="ms-auto flex items-center gap-2">
          <LocaleToggle locale={locale} label={t("shell.language")} />
          <UserMenu locale={locale} label={t("shell.user")} signOut={t("shell.signOut")} />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-10" data-testid="no-workspace">
        <h1 className="text-2xl font-semibold">{t("workspaceUi.title")}</h1>
        <p className="mb-5 mt-2 text-[var(--muted)]">{t("workspaceUi.body")}</p>
        <AutoWorkspace locale={locale} />
        <DeleteAccount locale={locale} />
      </main>
    </div>
  );
}
