const SEV: Record<string, string> = { critical: "chip-critical", high: "chip-high", medium: "chip-medium", low: "chip-neutral" };
export function SeverityChip({ severity }: { severity: string }) {
  return <span className={`chip ${SEV[severity] ?? SEV.low}`}>{severity}</span>;
}
const ST: Record<string, string> = { pass: "chip-pass", fail: "chip-fail", unknown: "chip-neutral" };
export function StatusChip({ kind, label }: { kind: "pass" | "fail" | "unknown"; label: string }) {
  return <span className={`chip ${ST[kind]}`}>{label}</span>;
}
