import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({ test: { setupFiles: [fileURLToPath(new URL("../../tests/setup/db-guard.ts", import.meta.url))] } });
