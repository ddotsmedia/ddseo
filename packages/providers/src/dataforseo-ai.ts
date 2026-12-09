import type { AiAnswer, AiAnswerProvider, AiAnswerQuery, ProviderResult } from "./index.js";
import { DATAFORSEO_RATES_USD } from "./index.js";

const BASE = "https://api.dataforseo.com/v3/ai_optimization";
const OK = 20000;
const SURFACE_PATH: Record<string, string> = { chatgpt: "chat_gpt", gemini: "gemini", claude: "claude", perplexity: "perplexity" };

interface RawItem { markdown?: string; text?: string; sections?: { type?: string; text?: string }[]; sources?: { url?: string }[]; references?: { url?: string }[]; annotations?: { url?: string }[] }
interface Raw { model?: string; model_name?: string; items?: RawItem[] }

/** Normalises the answer text and citation URLs out of the provider payload. Shapes are asserted against recorded fixtures; verify against live responses when credentials exist (docs/BLOCKERS.md). */
export function normalizeAiAnswer(r: Raw | undefined): AiAnswer | null {
  const items = r?.items ?? [];
  const text = items.map((i) => i.markdown ?? i.text ?? (i.sections ?? []).filter((s) => s.type === "text").map((s) => s.text ?? "").join("\n")).filter(Boolean).join("\n").trim();
  if (!text) return null;
  const seen = new Set<string>();
  const citations = items.flatMap((i) => [...(i.sources ?? []), ...(i.references ?? []), ...(i.annotations ?? [])]).flatMap((c) => {
    if (!c.url || seen.has(c.url)) return [];
    seen.add(c.url);
    try { return [{ url: c.url, domain: new URL(c.url).hostname.replace(/^www\./, "") }]; } catch { return []; }
  });
  return { text, citations, model: r?.model ?? r?.model_name ?? null };
}

/** DataForSEO LLM Scraper (ai_interface: what the consumer product shows) and LLM Responses (ai_model_api: the model API). The two are different methods and are never merged. */
export class DataForSeoAi implements AiAnswerProvider {
  constructor(private readonly auth: { login: string; password: string }, private readonly fetchFn: typeof fetch = fetch) {}

  estimateUsd(q: AiAnswerQuery[]): number {
    return q.reduce((s, x) => s + (x.method === "ai_interface" ? DATAFORSEO_RATES_USD.llm_scraper_standard : 0.003), 0);
  }

  async fetch(q: AiAnswerQuery): Promise<ProviderResult<AiAnswer>> {
    const endpoint = q.method === "ai_interface" ? "llm_scraper" : "llm_responses";
    const mk = (data: AiAnswer | null, status: ProviderResult<AiAnswer>["status"], cost = 0, ref: string | null = null): ProviderResult<AiAnswer> => ({
      data, status, infoClass: "observed", source: "dataforseo", endpoint, method: q.method, methodology: q.method === "ai_interface" ? "Consumer AI interface answer captured by DataForSEO LLM Scraper" : "Model API answer via DataForSEO LLM Responses (no product UI, no live search unless the model does it)",
      observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref,
    });
    const surface = SURFACE_PATH[q.surface];
    if (!surface && q.surface !== "google_ai_mode") return mk(null, "unavailable");
    const [path, body] = q.surface === "google_ai_mode"
      ? ["https://api.dataforseo.com/v3/serp/google/ai_mode/live/advanced", [{ keyword: q.prompt, location_code: q.locationCode, language_code: q.languageCode }]]
      : q.method === "ai_interface"
      ? [`${BASE}/${surface}/llm_scraper/live/advanced`, [{ keyword: q.prompt, location_code: q.locationCode, language_code: q.languageCode }]]
      : [`${BASE}/${surface}/llm_responses/live`, [{ user_prompt: q.prompt, ...(q.locationCode ? { location_code: q.locationCode } : {}), language_code: q.languageCode }]];
    try {
      const res = await this.fetchFn(path, { method: "POST", headers: { authorization: `Basic ${Buffer.from(`${this.auth.login}:${this.auth.password}`).toString("base64")}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 401 || res.status === 403) return mk(null, "refused");
      if (!res.ok) return mk(null, "failed");
      const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: Raw[] | null }[] };
      const t = b.tasks?.[0];
      if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
      const a = normalizeAiAnswer(t.result?.[0]);
      return a ? mk(a, "ok", t.cost ?? 0, t.id ?? null) : mk(null, "no_data", t.cost ?? 0, t.id ?? null);
    } catch { return mk(null, "failed"); }
  }
}
