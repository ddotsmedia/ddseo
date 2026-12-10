/** One-sentence help next to a metric: hover, focus or tap. Works without JavaScript (CSS only). */
export function InfoTip({ text, label = "Help" }: { text: string; label?: string }) {
  return (
    <span className="info-tip" tabIndex={0} role="note" aria-label={`${label}: ${text}`}>
      <span aria-hidden="true">ⓘ</span>
      <span className="info-tip-body" role="tooltip">{text}</span>
    </span>
  );
}
