import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
// Acceptance gates run against a real Postgres (DATABASE_URL, a *_test database only), local fixture servers and the real API/worker code. Files run one at a time.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 60_000, fileParallelism: false, include: ["*.test.ts"], env: { FREE_TIER_LIMITS: "0", REDIS_URL: (process.env.REDIS_URL ?? "").replace("/1", "/3") }, setupFiles: [fileURLToPath(new URL("../setup/db-guard.ts", import.meta.url))] } });
