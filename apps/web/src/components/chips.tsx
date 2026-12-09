const SEV: Record<string, string> = {
  critical: "bg-red-100 text-red-800", high: "bg-orange-100 text-orange-800", medium: "bg-amber-100 text-amber-800", low: "bg-slate-100 text-slate-700",
};
export function SeverityChip({ severity }: { severity: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${SEV[severity] ?? SEV.low}`}>{severity}</span>;
}
const ST: Record<string, string> = { pass: "bg-emerald-100 text-emerald-800", fail: "bg-red-100 text-red-800", unknown: "bg-slate-100 text-slate-600" };
export function StatusChip({ kind, label }: { kind: "pass" | "fail" | "unknown"; label: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ST[kind]}`}>{label}</span>;
}
