import { describe, it, expect, vi, afterEach } from "vitest";

const saved = { a: process.env.DATABASE_URL, b: process.env.DB_OWNER_URL };
afterEach(() => { process.env.DATABASE_URL = saved.a; process.env.DB_OWNER_URL = saved.b; if (saved.a === undefined) delete process.env.DATABASE_URL; if (saved.b === undefined) delete process.env.DB_OWNER_URL; vi.resetModules(); });

describe("test database guard", () => {
  it("refuses to run when DATABASE_URL or DB_OWNER_URL points at the dev database", async () => {
    process.env.DATABASE_URL = "postgres://ddseo_app:x@localhost:5440/ddseo";
    await expect(import("../../../tests/setup/db-guard.ts?dev1")).rejects.toThrow(/not a test database/);
    process.env.DATABASE_URL = "postgres://ddseo_app:x@localhost:5440/ddseo_test";
    process.env.DB_OWNER_URL = "postgres://ddseo_owner:x@localhost:5440/ddseo";
    await expect(import("../../../tests/setup/db-guard.ts?dev2")).rejects.toThrow(/DB_OWNER_URL/);
  });
  it("allows ddseo_test and unset URLs", async () => {
    process.env.DATABASE_URL = "postgres://ddseo_app:x@localhost:5440/ddseo_test";
    process.env.DB_OWNER_URL = "postgres://ddseo_owner:x@localhost:5440/ddseo_test";
    await expect(import("../../../tests/setup/db-guard.ts?ok1")).resolves.toBeDefined();
  });
});
