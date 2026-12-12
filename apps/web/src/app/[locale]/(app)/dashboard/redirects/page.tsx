import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { RedirectCleanup } from "@/components/c4a";

export default async function RedirectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  const orgs = await getOrgs();
  const role = orgs.ok ? orgs.data.find((o) => o.id === org)?.role : undefined;
  const res = org && project ? await apiGet<Parameters<typeof RedirectCleanup>[0]["batches"]>(`/api/projects/${project}/fix-queue?kind=redirect_cleanup`, org) : null;
  return (
    <section className="grid max-w-4xl gap-4">
      <PageHeader title={x("Redirect and 404 cleanup", "تنظيف التحويلات و404")} sub={x("Broken pages and redirect chains turned into one-hop 301 rules for nginx, Apache, Cloudflare, Vercel, Netlify and WordPress.", "الصفحات المعطلة وسلاسل التحويل تتحول إلى قواعد 301 بقفزة واحدة لـ nginx وApache وCloudflare وVercel وNetlify وWordPress.")} />
      {org && project && res?.ok ? <RedirectCleanup org={org} project={project} locale={locale} batches={res.data} canWrite={role !== undefined && role !== "client_viewer"} /> : <p role="alert" className="text-[var(--danger)]">{x("Redirect batch could not be loaded.", "تعذر تحميل دفعة التحويلات.")}</p>}
    </section>
  );
}
