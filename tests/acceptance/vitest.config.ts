import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
// Acceptance gates run against a real Postgres (DATABASE_URL, a *_test database only), local fixture servers and the real API/worker code. Files run one at a time.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 60_000, fileParallelism: false, include: ["*.test.ts"], setupFiles: [fileURLToPath(new URL("../setup/db-guard.ts", import.meta.url))] } });
