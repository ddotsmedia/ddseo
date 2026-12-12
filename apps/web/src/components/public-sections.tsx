import Link from "next/link";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
type Plans = { free: Record<string, number>; growth: Record<string, number> };

/** "What is SEO / AEO / GEO?" three plain cards, each with one example. */
export function Explainer({ locale }: { locale: string }) {
  const cards = [
    { k: "SEO", name: { en: "SEO: be found on Google", ar: "SEO: يجدك الناس على Google" }, what: { en: "Search engine optimisation helps your pages show up when people search.", ar: "تحسين محركات البحث يساعد صفحاتك على الظهور عندما يبحث الناس." }, ex: { en: "Example: someone searches “dentist in Dubai” and your clinic is on page one.", ar: "مثال: يبحث شخص عن «طبيب أسنان في دبي» وتظهر عيادتك في الصفحة الأولى." } },
    { k: "AEO", name: { en: "AEO: be the answer", ar: "AEO: كن أنت الإجابة" }, what: { en: "Answer engine optimisation helps search show your text as the direct answer.", ar: "تحسين محركات الإجابة يجعل البحث يعرض نصك كإجابة مباشرة." }, ex: { en: "Example: Google shows your two-line answer in a box above the results.", ar: "مثال: يعرض Google إجابتك في سطرين داخل مربع أعلى النتائج." } },
    { k: "GEO", name: { en: "GEO: be named by AI", ar: "GEO: يذكرك الذكاء الاصطناعي" }, what: { en: "Generative engine optimisation helps ChatGPT, Gemini and others mention and link to you.", ar: "تحسين محركات الذكاء التوليدي يجعل ChatGPT وGemini وغيرهما يذكرونك ويربطون بك." }, ex: { en: "Example: someone asks an AI for the best dentist in Dubai and it names your clinic.", ar: "مثال: يسأل شخص الذكاء الاصطناعي عن أفضل طبيب أسنان في دبي فيذكر عيادتك." } },
  ];
  return (
    <section aria-labelledby="explainer-h" data-testid="explainer">
      <h2 id="explainer-h" className="text-xl font-semibold">{t2({ en: "What is SEO, AEO and GEO?", ar: "ما هو SEO وAEO وGEO؟" }, locale)}</h2>
      <ul className="mt-4 grid gap-3 md:grid-cols-3">
        {cards.map((c) => (
          <li key={c.k} className="card grid content-start gap-2">
            <span className="w-fit rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-xs font-bold text-[var(--accent)]">{c.k}</span>
            <h3 className="font-semibold">{t2(c.name, locale)}</h3>
            <p className="text-sm">{t2(c.what, locale)}</p>
            <p className="text-sm text-[var(--muted)]">{t2(c.ex, locale)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function loadPlans(): Promise<Plans | null> {
  try { const r = await Promise.race([fetch(`${API}/api/public/plans`, { next: { revalidate: 60 } }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]); return r.ok ? await r.json() : null; } catch { return null; }
}

/** Free vs Growth in plain numbers. The numbers come from the API (shared/plan.ts), the same source the server enforces. */
export async function PlanCard({ locale }: { locale: string }) {
  const p = await loadPlans();
  const rows: [string, string, string][] = p ? [
    [t2({ en: "Projects (websites)", ar: "المشاريع (المواقع)" }, locale), String(p.free.projects), String(p.growth.projects)],
    [t2({ en: "Pages audited per month", ar: "صفحات تُفحص شهرياً" }, locale), `${p.free.crawledPagesPerMonth} (${p.free.verifiedCrawlPages} ${t2({ en: "after you verify your site", ar: "بعد توثيق موقعك" }, locale)})`, String(p.growth.crawledPagesPerMonth)],
    [t2({ en: "Tracked keywords", ar: "كلمات مفتاحية متتبعة" }, locale), String(p.free.trackedKeywords), String(p.growth.trackedKeywords)],
    [t2({ en: "AI prompts to track", ar: "أسئلة ذكاء اصطناعي للتتبع" }, locale), String(p.free.aiPrompts), String(p.growth.aiPrompts)],
    [t2({ en: "Keyword look-ups per day", ar: "عمليات بحث الكلمات يومياً" }, locale), String(p.free.keywordLookupsPerDay), String(p.growth.keywordLookupsPerDay)],
    [t2({ en: "AI prompt checks per week", ar: "فحوص أسئلة الذكاء أسبوعياً" }, locale), String(p.free.aiPromptRunsPerWeek), String(p.growth.aiPromptRunsPerWeek)],
  ] : [];
  return (
    <section aria-labelledby="plan-h" data-testid="plan-card">
      <h2 id="plan-h" className="text-xl font-semibold">{t2({ en: "Start free. Upgrade when you want more.", ar: "ابدأ مجاناً. وارقَ عندما تريد المزيد." }, locale)}</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{t2({ en: "No card and no key to start. A licence key upgrades you to Growth for 90 days.", ar: "بلا بطاقة وبلا مفتاح للبدء. مفتاح الترخيص يرقّيك إلى Growth لمدة 90 يوماً." }, locale)}</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="card grid content-start gap-1"><h3 className="font-semibold">{t2({ en: "Free", ar: "مجاني" }, locale)}</h3><p className="text-sm text-[var(--muted)]">{t2({ en: "Forever, no card.", ar: "دائماً، بلا بطاقة." }, locale)}</p><Link href={`${lp(locale)}/sign-up`} className="btn mt-2 w-fit">{t2({ en: "Start free", ar: "ابدأ مجاناً" }, locale)}</Link></div>
        <div className="card grid content-start gap-1"><h3 className="font-semibold">Growth</h3><p className="text-sm text-[var(--muted)]">{t2({ en: "90 days with a licence key.", ar: "90 يوماً بمفتاح ترخيص." }, locale)}</p><Link href={`${lp(locale)}/request-licence`} className="btn btn-ghost mt-2 w-fit">{t2({ en: "Get a Growth key", ar: "احصل على مفتاح Growth" }, locale)}</Link></div>
      </div>
      {rows.length > 0 && (
        <div className="card mt-3 overflow-x-auto p-0" role="region" tabIndex={0} aria-label={t2({ en: "What you get", ar: "ما تحصل عليه" }, locale)}>
          <table className="w-full min-w-[22rem] text-start text-sm"><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="p-3 text-start font-medium">{t2({ en: "What you get", ar: "ما تحصل عليه" }, locale)}</th><th className="p-3 text-start font-medium">{t2({ en: "Free", ar: "مجاني" }, locale)}</th><th className="p-3 text-start font-medium">Growth</th></tr></thead>
            <tbody>{rows.map(([a, f, g]) => <tr key={a} className="border-b border-[var(--border)] last:border-0"><td className="p-3">{a}</td><td className="p-3">{f}</td><td className="p-3">{g}</td></tr>)}</tbody></table>
        </div>
      )}
    </section>
  );
}
