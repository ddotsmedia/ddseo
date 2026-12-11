"use client";

/** "Save as PDF": opens the browser print dialog. The print stylesheet (globals.css @media print) hides the app chrome. */
export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="btn btn-ghost no-print" onClick={() => window.print()} data-testid="print-button">{label}</button>;
}
