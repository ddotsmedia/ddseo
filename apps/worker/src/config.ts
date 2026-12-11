import { FilesystemStorage, resolveEvidenceDir, R2Storage, type StorageProvider } from "@ddseo/shared";
import { guardedProbes } from "@ddseo/crawler";
import { pingIndexNow } from "@ddseo/providers";
import { renderHtmlToPdf } from "./pdf.js";
import type { RunOptions } from "./pipeline.js";

/** Evidence store: R2 when its credentials are set, else a local directory (dev). */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): StorageProvider {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = env;
  if (account && key && secret && bucket) {
    return new R2Storage({ endpoint: `https://${account}.r2.cloudflarestorage.com`, accessKeyId: key, secretAccessKey: secret, bucket });
  }
  return new FilesystemStorage(resolveEvidenceDir(env));
}

/** Worker/CLI options from the environment. SITE_PROBES=1 enables outbound probes (external links, http->https, TLS). */
export function runOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): RunOptions {
  return {
    storage: storageFromEnv(env),
    evidenceRetainDays: Number(env.EVIDENCE_RETAIN_DAYS ?? 30),
    // IndexNow: needs INDEXNOW_KEY and the key file hosted at https://<host>/<key>.txt by the site owner.
    renderPdf: env.REPORT_PDF === "1" ? renderHtmlToPdf : undefined,   // needs Chromium (pnpm exec playwright install chromium)
    onVerifiedUrls: env.INDEXNOW_KEY ? async (host, urls) => { await pingIndexNow(fetch, { host, key: env.INDEXNOW_KEY!, urls }); } : undefined,
    probes: env.SITE_PROBES === "1" ? guardedProbes({}, env.CRAWL_USER_AGENT) : undefined,
  };
}

const SURFACES = ["chatgpt", "gemini", "claude", "perplexity", "google_ai_mode"] as const;
/** AI answer surfaces collected for prompt tracking. Claude is on by default (DataForSEO LLM responses); override with AI_SURFACES=chatgpt,claude,... Unknown names are ignored. Grok is not offered by any provider yet. */
export function aiSurfaces(env: NodeJS.ProcessEnv = process.env): { surface: (typeof SURFACES)[number]; method: "ai_interface" }[] {
  const wanted = (env.AI_SURFACES ?? "chatgpt,perplexity,claude").split(",").map((s) => s.trim().toLowerCase());
  const list = SURFACES.filter((s) => wanted.includes(s));
  return (list.length ? list : (["chatgpt", "claude", "perplexity"] as const)).map((surface) => ({ surface, method: "ai_interface" as const }));
}
