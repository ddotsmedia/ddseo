import { z } from "zod";

/** Blueprint §4: four information classes. Every displayed number belongs to exactly one. */
export const InfoClass = z.enum(["connected", "observed", "estimated", "generated"]);
export type InfoClass = z.infer<typeof InfoClass>;

/** Status is never a number: missing/filtered/failed data is never rendered as zero. */
export const ObservationStatus = z.enum([
  "ok", "no_data", "filtered", "refused", "unavailable", "failed", "stale",
]);
export type ObservationStatus = z.infer<typeof ObservationStatus>;

/** AI observations: interface scraping and model-API calls are never merged into one series. */
export const CollectionMethod = z.enum([
  "crawl_http", "crawl_render", "connector_api", "provider_serp", "provider_labs",
  "ai_interface", "ai_model_api", "ai_generated", "manual",
]);
export type CollectionMethod = z.infer<typeof CollectionMethod>;

export const ObservationInput = z.object({
  projectId: z.string().uuid(),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  infoClass: InfoClass,
  source: z.string().min(1),          // e.g. "ddseo-crawler", "gsc", "dataforseo"
  method: CollectionMethod,
  observedAt: z.coerce.date(),
  geo: z.string().nullable().default(null),
  lang: z.string().nullable().default(null),
  deviceOrSurface: z.string().nullable().default(null),
  sourceVersion: z.string().nullable().default(null),
  status: ObservationStatus,
  value: z.unknown().nullable().default(null),
  evidenceId: z.string().uuid().nullable().default(null),
  methodology: z.string().nullable().default(null), // required for "estimated"
  isDemo: z.boolean().default(false),
}).superRefine((o, ctx) => {
  if (o.infoClass === "estimated" && !o.methodology)
    ctx.addIssue({ code: "custom", path: ["methodology"], message: "estimated observations need provider methodology" });
  if (o.status !== "ok" && o.value !== null && o.value !== undefined)
    ctx.addIssue({ code: "custom", path: ["value"], message: "non-ok observations carry no value" });
  if (o.infoClass === "generated" && o.method !== "ai_generated")
    ctx.addIssue({ code: "custom", path: ["method"], message: "generated class requires ai_generated method" });
});
export type ObservationInput = z.infer<typeof ObservationInput>;

/** Display helper: never coerce missing data to 0. */
export function displayValue(status: ObservationStatus, value: number | null): string {
  if (status !== "ok" || value === null) return "—";
  return value.toLocaleString("en-US");
}
