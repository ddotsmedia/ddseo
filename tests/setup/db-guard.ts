// Vitest setup: refuses to run when the database URLs point at anything but a test database.
// Tests create, update and purge data freely; the dev database holds the owner's real projects and must never be touched.
const dbName = (u: string) => { try { return new URL(u).pathname.replace(/^\//, ""); } catch { return ""; } };
for (const k of ["DATABASE_URL", "DB_OWNER_URL"] as const) {
  const v = process.env[k];
  if (v && !/_test$/.test(dbName(v))) {
    throw new Error(`Refusing to run tests: ${k} points at database "${dbName(v)}", which is not a test database (name must end in _test). Run tests with "pnpm test" (it uses ddseo_test), or export DATABASE_URL/DB_OWNER_URL for ddseo_test.`);
  }
}
