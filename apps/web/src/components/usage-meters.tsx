type Lab = { en: string; ar: string; period: "total" | "month" | "day" | "week" };
const LIMIT_LABELS: Record<string, Lab> = {
  projects: { en: "Projects", ar: "المشاريع", period: "total" },
  crawledPagesPerMonth: { en: "Pages audited", ar: "صفحات تم فحصها", period: "month" },
  trackedKeywords: { en: "Tracked keywords", ar: "كلمات مفتاحية متتبعة", period: "total" },
  aiPrompts: { en: "AI prompts", ar: "أسئلة الذكاء الاصطناعي", period: "total" },
  keywordLookupsPerDay: { en: "Keyword lookups", ar: "عمليات بحث الكلمات", period: "day" },
  aiPromptRunsPerWeek: { en: "AI prompt checks", ar: "فحوصات أسئلة الذكاء الاصطناعي", period: "week" },
  providerSpendAedPerMonth: { en: "Provider spend (AED)", ar: "إنفاق المزودين (درهم)", period: "month" },
};

export type Meter = { kind: string; used: number; limit: number; remaining: number };
const PERIOD: Record<string, { en: string; ar: string }> = { total: { en: "", ar: "" }, month: { en: "this month", ar: "هذا الشهر" }, day: { en: "per day", ar: "يوميًا" }, week: { en: "per week", ar: "أسبوعيًا" } };

/** Used / limit bars. A full bar turns amber at 80% and red at 100%; the number is always written out (colour is never the only signal). */
export function UsageMeters({ meters, locale }: { meters: Meter[]; locale: string }) {
  const ar = locale === "ar";
  return (
    <ul className="grid gap-3" data-testid="usage-meters">
      {meters.map((m) => {
        const lab = LIMIT_LABELS[m.kind]; if (!lab) return null;
        const pct = m.limit > 0 ? Math.min(100, Math.round((m.used / m.limit) * 100)) : 100;
        const colour = pct >= 100 ? "bg-[var(--danger)]" : pct >= 80 ? "bg-[var(--amber)]" : "bg-[var(--accent)]";
        const per = PERIOD[lab.period]![ar ? "ar" : "en"];
        return (
          <li key={m.kind}>
            <div className="flex items-baseline justify-between gap-2 text-sm"><span>{ar ? lab.ar : lab.en}{per ? <span className="text-[var(--muted)]"> · {per}</span> : null}</span><span className="tabular-nums">{m.used.toLocaleString(locale)} / {m.limit.toLocaleString(locale)}</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--border)]" role="progressbar" aria-label={ar ? lab.ar : lab.en} aria-valuenow={m.used} aria-valuemin={0} aria-valuemax={m.limit}><div className={`h-full ${colour}`} style={{ width: `${pct}%` }} /></div>
          </li>
        );
      })}
    </ul>
  );
}
