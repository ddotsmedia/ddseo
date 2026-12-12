import { setRequestLocale } from "next-intl/server";
import { apiGet, getOrgs, resolveCtx } from "@/lib/api";
import { bi } from "@/lib/bi";
import { PageHeader } from "@/components/page-header";
import { PresenceView, type Presence } from "@/components/visibility";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{x("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [data, orgs] = await Promise.all([apiGet<Presence>(`/api/projects/${project}/platform-presence`, org), getOrgs()]);
  if (!data.ok) return <p role="alert" className="text-[var(--danger)]">{x("This is not available right now. Please try again later.", "هذه الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const canWrite = orgs.ok && ["owner", "admin", "analyst"].includes(orgs.data.find((o) => o.id === org)?.role ?? "");
  return (
    <section className="grid max-w-6xl gap-4" data-testid="platform-presence-page">
      <PageHeader title={x("Where your brand has a profile", "أين لعلامتك ملف تعريفي")} sub={x("A 10-platform checklist: website, Google Business Profile, Bing Places, YouTube, LinkedIn, Instagram, Facebook, X, TikTok and Wikidata.", "قائمة فحص لعشر منصات: الموقع وملف نشاطك على جوجل وأماكن بينج ويوتيوب ولينكدإن وإنستجرام وفيسبوك وإكس وتيك توك وويكي بيانات.")} />
      <PresenceView org={org} project={project} locale={locale} data={data.data} canWrite={canWrite} />
    </section>
  );
}
