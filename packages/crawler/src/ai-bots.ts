import robotsParser from "robots-parser";

/** AI crawlers checked by the AI Readiness Audit (RUN.md S2). Names are the robots.txt product tokens. */
export const AI_BOTS = [
  "GPTBot",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
  "CCBot",
  "meta-externalagent",
  "meta-externalfetcher",
] as const;

/** allowed/blocked come from the site root rule; unknown = no robots.txt evidence (never shown as allowed or blocked). */
export type AiBotStatus = "allowed" | "blocked" | "unknown";

export interface AiBotCheck { bot: string; status: AiBotStatus }

/** llms.txt presence as evidence: 200 = present, other HTTP status = absent, null = not checked. Never a ranking signal. */
export function llmsTxtPresence(status: number | null): "present" | "absent" | "unknown" {
  if (status === null) return "unknown";
  return status === 200 ? "present" : "absent";
}

export function checkAiBots(robotsTxt: string | null, origin: string, bots: readonly string[] = AI_BOTS): AiBotCheck[] {
  if (robotsTxt === null) return bots.map((bot) => ({ bot, status: "unknown" as const }));
  const robots = robotsParser(`${origin}/robots.txt`, robotsTxt);
  return bots.map((bot) => ({
    bot,
    status: robots.isAllowed(`${origin}/`, bot) === false ? "blocked" : "allowed",
  }));
}
