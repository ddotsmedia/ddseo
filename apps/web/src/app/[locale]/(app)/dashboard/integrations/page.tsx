import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, getProjects, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { IntegrationsManager } from "@/components/p2-integrations";
import { InstallButton } from "@/components/p2-misc";

export default async function Integrations({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org) return <p className="text-[var(--muted)]">{x("No workspace yet.", "لا توجد مساحة عمل بعد.")}</p>;
  const [eps, keys, sheets, orgs, projects] = await Promise.all([apiGet<never[]>("/api/integrations/endpoints", org), apiGet<never[]>("/api/integrations/keys", org), apiGet<never[]>("/api/integrations/sheets", org), getOrgs(), getProjects(org)]);
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  const base = (process.env.PUBLIC_BASE_URL ?? "https://ddotsseo.com").replace(/\/$/, "");
  return (
    <section className="grid max-w-3xl gap-4">
      <PageHeader title={x("Integrations", "التكاملات")} sub={x("Connect DDSEO to your chat, your tools and your own code.", "اربط DDSEO بالدردشة وأدواتك وكودك.")} action={<InstallButton locale={locale} />} />
      {eps.ok && keys.ok && sheets.ok ? <IntegrationsManager org={org} locale={locale} data={{ endpoints: eps.data, keys: keys.data, sheets: sheets.data, projects: projects.ok ? projects.data.map((p) => ({ id: p.id, name: p.name })) : [], canManage: role === "owner" || role === "admin", project: project ?? null, base }} /> : <p role="alert" className="text-[var(--danger)]">{x("Integrations could not be loaded. Try again shortly.", "تعذر تحميل التكاملات. حاول مجددًا بعد قليل.")}</p>}
    </section>
  );
}
