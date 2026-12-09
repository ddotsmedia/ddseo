import { FilesystemStorage, R2Storage, type StorageProvider } from "@ddseo/shared";
import { guardedProbes } from "@ddseo/crawler";
import type { RunOptions } from "./pipeline.js";

/** Evidence store: R2 when its credentials are set, else a local directory (dev). */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): StorageProvider {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = env;
  if (account && key && secret && bucket) {
    return new R2Storage({ endpoint: `https://${account}.r2.cloudflarestorage.com`, accessKeyId: key, secretAccessKey: secret, bucket });
  }
  return new FilesystemStorage(env.EVIDENCE_DIR ?? "./data/evidence");
}

/** Worker/CLI options from the environment. SITE_PROBES=1 enables outbound probes (external links, http->https, TLS). */
export function runOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): RunOptions {
  return {
    storage: storageFromEnv(env),
    evidenceRetainDays: Number(env.EVIDENCE_RETAIN_DAYS ?? 30),
    probes: env.SITE_PROBES === "1" ? guardedProbes({}, env.CRAWL_USER_AGENT) : undefined,
  };
}
