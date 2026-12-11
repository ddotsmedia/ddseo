import Link from "next/link";
import { WORKFLOW } from "@/lib/workflow";
import { appPath } from "@/lib/paths";

/** Easy mode home: four steps, each linking to pages that already exist. No new data. */
export function WorkflowHome({ locale }: { locale: string }) {
  const l = locale === "ar" ? "ar" : "en";
  return (
    <section aria-label={l === "ar" ? "اكتشف، اكتب، أصلح، أثبت" : "Find, Write, Fix, Prove"} data-testid="workflow-home" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {WORKFLOW.map((s) => (
        <div key={s.id} className="card">
          <h2 className="font-medium">{s.title[l]}</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">{s.sub[l]}</p>
          <ul className="mt-2 grid gap-1 text-sm">{s.links.map((k) => <li key={k.href + k.label.en}><Link href={appPath(locale, k.href)} className="text-[var(--accent)] hover:underline">{k.label[l]}</Link></li>)}</ul>
        </div>))}
    </section>
  );
}
