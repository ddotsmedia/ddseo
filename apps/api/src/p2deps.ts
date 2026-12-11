import type { MonitorDeps } from "./monitor.js";

/** Injection point for everything the plan 2T controllers reach out with (tests pass fakes and the loopback guard; production passes nothing). */
export const P2_DEPS = Symbol("P2_DEPS");
export interface P2Deps extends MonitorDeps {
  /** Google Sheets writer. Default: none (status no_provider until the Google OAuth app has the Sheets scope). */
  sheets?: (o: { spreadsheetId: string; sheetName: string; rows: (string | number)[][] }) => Promise<"ok" | "no_provider" | "failed">;
}
