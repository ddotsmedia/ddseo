/** Explicit AI-referral rule for GA4 traffic (RUN.md S3). Versioned: change the list only with a version bump. */
export const AI_REFERRAL_RULE = {
  version: 1,
  text: "Sessions whose sessionSource is one of these hosts (or a subdomain of them) count as AI referral. Matching is on the GA4 sessionSource value only; no other signal is used.",
  hosts: ["chatgpt.com", "perplexity.ai", "gemini.google.com", "copilot.microsoft.com", "claude.ai"],
} as const;

/** Returns "ai_referral" for a listed AI host, "other" otherwise. The source is GA4 sessionSource (a host or label). */
export function classifyAiReferral(source: string): "ai_referral" | "other" {
  const s = source.trim().toLowerCase().replace(/^www\./, "");
  return AI_REFERRAL_RULE.hosts.some((h) => s === h || s.endsWith(`.${h}`)) ? "ai_referral" : "other";
}
