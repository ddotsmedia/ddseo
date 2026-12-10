import { Inject } from "@nestjs/common";
import type { Llm } from "@ddseo/shared";

export const SUMMARY_LLM = Symbol("SUMMARY_LLM");
export interface SummaryLlm { call: Llm | null; model: string }
export const summaryLlmInject = () => Inject(SUMMARY_LLM);

export const HAIKU_MODEL = "claude-haiku-5-5";
/** Anthropic Messages API (Haiku). Only the metrics JSON is sent; never names, emails or customer text. Without ANTHROPIC_API_KEY the report uses the template summary. */
export function anthropicLlm(env = process.env, fetchFn: typeof fetch = fetch): SummaryLlm {
  const key = env.ANTHROPIC_API_KEY;
  if (!key) return { call: null, model: HAIKU_MODEL };
  return {
    model: env.SUMMARY_MODEL ?? HAIKU_MODEL,
    call: async ({ system, user }) => {
      const r = await fetchFn("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: env.SUMMARY_MODEL ?? HAIKU_MODEL, max_tokens: 900, system, messages: [{ role: "user", content: user }] }),
      });
      if (!r.ok) throw new Error("llm_unavailable");
      const j = (await r.json()) as { content?: { type: string; text?: string }[] };
      return (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    },
  };
}
