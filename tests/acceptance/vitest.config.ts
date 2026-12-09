import { defineConfig } from "vitest/config";
// Acceptance gates run against a real Postgres (DATABASE_URL), local fixture servers and the real API/worker code. Files run one at a time.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 60_000, fileParallelism: false, include: ["*.test.ts"] } });
