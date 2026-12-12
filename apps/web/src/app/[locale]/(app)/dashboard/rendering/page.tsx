import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ApiForm } from "@/components/api-form";

type Check = { url: string; status: string; value: null | { content: { issue: string | null; shareOnlyAfterJs: number | null }; links: { jsOnlyCount: number }; canonical: { differs: boolean }; parity: { issue: string | null }; infiniteScroll: { issue: string | null }; interstitial: { issue: string | null }; accessibility: { htmlLangMissing: boolean; imagesWithoutAlt: number; unlabelledFields: number; headingJumps: number } } };
type Merchant = { status: null | { merchantId: string; state: string; products: number | null; disapproved: number | null; withIssues: number | null; issues: { offerId: string; code: string; severity: string; description: string }[] } };

export default async function Rendering({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [rc, mc] = await Promise.all([apiGet<{ checks: Check[] | null }>(`/api/projects/${project}/render-checks`, org), apiGet<Merchant>(`/api/projects/${project}/merchant`, org)]);
  if (!rc.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{T("Rendering and shopping checks", "فحوص العرض والتسوق")}</h1>
      <div className="card grid gap-3"><h2 className="font-medium">{T("Rendering pack", "حزمة العرض")}</h2>
        <p className="text-xs text-[var(--muted)]">{T("Opens one of your pages in a real browser (desktop and mobile) and compares it with the raw HTML: JavaScript-only content and links, canonical and robots changes, mobile gaps, infinite scroll, full-screen overlays and basic accessibility. Up to 10 a day.", "يفتح صفحة من موقعك في متصفح حقيقي (حاسوب وجوال) ويقارنها بالـHTML الخام: محتوى وروابط تعتمد على جافاسكربت، تغيّر الكانونيكال والروبوتس، فجوات الجوال، التمرير اللانهائي، النوافذ المغطية للشاشة وإمكانية الوصول الأساسية. حتى 10 يوميًا.")}</p>
        <ApiForm org={org} project={project} path="/api/projects/{project}/render-checks" fields={[{ name: "url", label: T("Page address", "عنوان الصفحة"), type: "url", required: true }]} button={T("Check page", "افحص الصفحة")} ok={T("Queued. Refresh in a minute.", "في الطابور. حدّث بعد دقيقة.")} />
        {rc.data.checks === null ? <p className="text-sm text-[var(--muted)]">{T("No checks yet.", "لا فحوص بعد.")}</p> : rc.data.checks.map((c) => (
          <div key={c.url} className="text-sm"><h3 className="break-all font-medium">{c.url}</h3>
            {c.value === null ? <p className="text-[var(--muted)]">{T("The check could not be completed.", "تعذّر إكمال الفحص.")}</p> : <ul className="ms-5 list-disc">
              {[c.value.content.issue, c.value.parity.issue, c.value.infiniteScroll.issue, c.value.interstitial.issue, c.value.links.jsOnlyCount ? `${c.value.links.jsOnlyCount} ${T("links exist only after JavaScript runs", "رابطًا لا يظهر إلا بعد تشغيل جافاسكربت")}` : null, c.value.canonical.differs ? T("The canonical changes after JavaScript runs.", "يتغير الكانونيكال بعد تشغيل جافاسكربت.") : null, c.value.accessibility.htmlLangMissing ? T("The page has no language attribute.", "لا سمة لغة للصفحة.") : null, c.value.accessibility.imagesWithoutAlt ? `${c.value.accessibility.imagesWithoutAlt} ${T("images have no alt text", "صور بلا نص بديل")}` : null, c.value.accessibility.unlabelledFields ? `${c.value.accessibility.unlabelledFields} ${T("form fields have no label", "حقول نماذج بلا تسمية")}` : null].filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}
            </ul>}</div>
        ))}</div>
      <div className="card grid gap-3"><h2 className="font-medium">Google Merchant Center</h2>
        <p className="text-xs text-[var(--muted)]">{T("Feed disapprovals and issues. Needs a Google connection that granted Merchant access.", "رفض ومشكلات خلاصة المنتجات. يحتاج اتصال Google بصلاحية Merchant.")}</p>
        <ApiForm org={org} project={project} path="/api/projects/{project}/merchant/sync" fields={[{ name: "merchantId", label: T("Merchant Center ID", "معرّف Merchant Center"), required: true }]} button={T("Check feed", "افحص الخلاصة")} ok={T("Queued. Refresh in a minute.", "في الطابور. حدّث بعد دقيقة.")} />
        {mc.ok && mc.data.status && (mc.data.status.state !== "ok" ? <p className="text-sm text-[var(--muted)]">{T("The last check could not read the feed (no data, not zero).", "تعذّر على الفحص الأخير قراءة الخلاصة (لا بيانات وليس صفرًا).")}</p> : <div className="text-sm"><p>{mc.data.status.products} {T("products", "منتج")} · {mc.data.status.withIssues} {T("with issues", "بمشكلات")} · {mc.data.status.disapproved} {T("disapproved", "مرفوض")}</p><ul className="mt-1 grid gap-0.5">{mc.data.status.issues.slice(0, 20).map((i, k) => <li key={k}>{i.offerId}: {i.code} ({i.severity}) {i.description}</li>)}</ul></div>)}</div>
    </section>
  );
}
