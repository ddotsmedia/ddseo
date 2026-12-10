import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({ test: { env: { ADMIN_REQUIRE_2FA: "0", FREE_TIER_LIMITS: "0" }, fileParallelism: false, testTimeout: 30_000, setupFiles: [fileURLToPath(new URL("../../tests/setup/db-guard.ts", import.meta.url))] } });
