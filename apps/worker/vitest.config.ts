import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Crawl pipeline tests start local servers, Redis queues and Chromium; files run one at a time so Chromium-heavy files cannot starve the BullMQ test when the whole monorepo runs in parallel.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000, fileParallelism: false, env: { REDIS_URL: (process.env.REDIS_URL ?? "").replace("/1", "/2") }, setupFiles: [fileURLToPath(new URL("../../tests/setup/db-guard.ts", import.meta.url))] } });
