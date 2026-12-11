import type { CollectionMethod, InfoClass, ObservationStatus } from "@ddseo/shared";

/** Blueprint §7 adapter contract: every provider call returns provenance and cost, never a bare number. */
export interface ProviderResult<T> {
  data: T | null;
  status: ObservationStatus;
  infoClass: InfoClass;
  source: string;            // provider name
  endpoint: string;          // provider_contracts.endpoint
  method: CollectionMethod;
  methodology: string | null;
  observedAt: Date;
  costUnits: number;         // provider billing units consumed
  costUsd: number;
  chargeRef: string | null;  // provider task id, for reconciliation
}

export type SerpEngine = "google" | "bing" | "yahoo" | "yandex" | "baidu" | "youtube";
export const SERP_ENGINES: readonly SerpEngine[] = ["google", "bing", "yahoo", "yandex", "baidu", "youtube"];
export interface SerpQuery { keyword: string; locationCode: number; languageCode: string; device: "desktop" | "mobile"; depth: number; /** default google */ engine?: SerpEngine; /** local SERP: full location name (city,region,country); wins over locationCode */ locationName?: string }
export interface SerpItem { rank: number; url: string; domain: string; type: string; title?: string; channel?: string; sources?: { url: string; domain: string }[] }
export interface SerpProvider { estimateUsd(q: SerpQuery[], priority: "standard" | "live"): number; fetch(q: SerpQuery, priority: "standard" | "live"): Promise<ProviderResult<SerpItem[]>> }

export interface AiAnswerQuery { prompt: string; surface: "chatgpt" | "gemini" | "claude" | "perplexity" | "google_ai_mode"; method: "ai_interface" | "ai_model_api"; locationCode?: number; languageCode: string }
export interface AiAnswer { text: string; citations: { url: string; domain: string }[]; model: string | null }
export interface AiAnswerProvider { estimateUsd(q: AiAnswerQuery[]): number; fetch(q: AiAnswerQuery): Promise<ProviderResult<AiAnswer>> }

/** Published DataForSEO rates (Nov 2026). Mirrors provider_contracts; contract table wins at runtime. */
export const DATAFORSEO_RATES_USD = { serp_standard: 0.0006, serp_live: 0.002, llm_scraper_standard: 0.0012, llm_mentions_request: 0.1, llm_mentions_row: 0.001 } as const;

export function estimateSerpUsd(n: number, priority: "standard" | "live"): number {
  return n * (priority === "live" ? DATAFORSEO_RATES_USD.serp_live : DATAFORSEO_RATES_USD.serp_standard);
}
export * from "./google.js";
export * from "./tokens.js";
export * from "./indexnow.js";
export * from "./bing.js";
export * from "./dataforseo.js";
export * from "./dataforseo-labs.js";
export * from "./dataforseo-ai.js";
export * from "./knowledge.js";
export * from "./clarity.js";
export * from "./dataforseo-ai-volume.js";
export * from "./dataforseo-backlinks.js";
export * from "./dataforseo-mentions.js";
export * from "./merchant.js";
export * from "./wordpress.js";
export * from "./local.js";
export * from "./dataforseo-keyword-intel.js";
