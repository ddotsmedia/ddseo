import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { bi } from "@/lib/bi";

export const metadata: Metadata = { title: "DDSEO public API", description: "Read-only REST API for your DDSEO projects, issues, ranks and AI metrics. OpenAPI 3 description." };

const ROWS: [string, string, string][] = [
  ["GET /api/v1/projects", "Your projects.", "مشاريعك."],
  ["GET /api/v1/projects/{projectId}/findings?state=&severity=&limit=", "Audit issues with severity, state and the number of affected pages.", "مشكلات الفحص مع الخطورة والحالة وعدد الصفحات المتأثرة."],
  ["GET /api/v1/projects/{projectId}/ranks", "Latest tracked position per keyword (null = not in the checked results) and the previous one.", "آخر مركز لكل كلمة متتبَّعة (null = خارج النتائج المفحوصة) والمركز السابق."],
  ["GET /api/v1/projects/{projectId}/ai-metrics", "Answers, mentions, mention rate and citations per AI assistant over the last 28 days.", "الإجابات والذكر ونسبة الذكر والاقتباسات لكل مساعد ذكاء اصطناعي خلال آخر 28 يومًا."],
  ["GET /api/v1/projects/{projectId}/export/{dataset}.csv", "CSV for Looker Studio, Sheets or BI tools. Datasets: findings, ranks, actions, ai_metrics.", "ملف CSV لـ Looker Studio أو Sheets أو أدوات التحليل. المجموعات: findings وranks وactions وai_metrics."],
];
export default async function ApiDocs({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const x = bi(locale);
  return (
    <article className="mx-auto grid max-w-3xl gap-4 px-4 py-10" data-testid="api-docs">
      <h1 className="text-3xl font-semibold">{x("DDSEO public API", "واجهة DDSEO العامة")}</h1>
      <p className="text-[var(--muted)]">{x("Read your DDSEO data from your own tools. The API is read-only and returns DDSEO's own derived values; raw provider data is never included.", "اقرأ بيانات DDSEO من أدواتك. الواجهة للقراءة فقط وتعيد القيم المشتقة من DDSEO؛ لا تتضمن بيانات المزودين الخام أبدًا.")}</p>
      <section className="card grid gap-2"><h2 className="font-medium">{x("Get a key", "احصل على مفتاح")}</h2><p className="text-sm">{x("Sign in, open Integrations and create an API key. It is shown once. Send it as a bearer token:", "سجّل الدخول وافتح التكاملات وأنشئ مفتاح API. يظهر مرة واحدة. أرسله كرمز Bearer:")}</p><pre dir="ltr" className="overflow-x-auto rounded bg-[var(--accent-tint)] p-3 text-xs">{`curl -H "Authorization: Bearer ddk_xxxxxxxxxxxx_..." https://ddotsseo.com/api/v1/projects`}</pre></section>
      <section className="card grid gap-2"><h2 className="font-medium">{x("Endpoints", "نقاط النهاية")}</h2><ul className="grid gap-3 text-sm">{ROWS.map(([p, en, ar]) => <li key={p}><code dir="ltr" className="break-all text-xs">{p}</code><br />{x(en, ar)}</li>)}</ul></section>
      <section className="card grid gap-2"><h2 className="font-medium">{x("Limits", "الحدود")}</h2><p className="text-sm">{x("Requests per key per hour: 100 on the free plan, 1,000 with a licence. Responses carry X-RateLimit-Limit; at the limit you get 429 and Retry-After. A revoked key stops working at once.", "الطلبات لكل مفتاح في الساعة: 100 للخطة المجانية و1000 مع الترخيص. تحمل الاستجابات X-RateLimit-Limit؛ عند بلوغ الحد تحصل على 429 وRetry-After. يتوقف المفتاح الملغى فورًا.")}</p></section>
      <section className="card grid gap-2"><h2 className="font-medium">OpenAPI</h2><p className="text-sm"><a className="underline" href="/api/v1/openapi.json" dir="ltr">/api/v1/openapi.json</a> {x("(OpenAPI 3.0). Import it into Postman, Insomnia or a code generator.", "(OpenAPI 3.0). استورده في Postman أو Insomnia أو مولّد أكواد.")}</p></section>
      <section className="card grid gap-2"><h2 className="font-medium">{x("Webhooks", "الويبهوكات")}</h2><p className="text-sm">{x("DDSEO can also call you: finding.created, crawl.completed, rank.changed and monitor.alert. Each call is JSON with the headers X-DDSEO-Event, X-DDSEO-Timestamp and X-DDSEO-Signature (sha256 HMAC of \"timestamp.body\" with your signing secret). Failed deliveries are retried up to 4 times.", "يستطيع DDSEO أيضًا استدعاءك: finding.created وcrawl.completed وrank.changed وmonitor.alert. كل استدعاء JSON مع الترويسات X-DDSEO-Event وX-DDSEO-Timestamp وX-DDSEO-Signature (HMAC بخوارزمية sha256 للنص \"timestamp.body\" بسر التوقيع). تُعاد المحاولة للتسليمات الفاشلة حتى 4 مرات.")}</p></section>
    </article>
  );
}
