import { describe, it, expect } from "vitest";
import { dueReminder, generateLicenceKey, hashLicenceKey, licenceState, normalizeLicenceKey } from "./licence.js";

describe("licence keys", () => {
  it("generates DDSEO-XXXX-XXXX-XXXX keys without ambiguous characters and normalises input", () => {
    for (let i = 0; i < 50; i++) expect(normalizeLicenceKey(generateLicenceKey())).not.toBeNull();
    expect(normalizeLicenceKey(" ddseo-abcd-efgh-jkmn ")).toBe("DDSEO-ABCD-EFGH-JKMN");
    expect(normalizeLicenceKey("DDSEO-ABCD-EFGH-JKM0")).toBeNull();
    expect(normalizeLicenceKey("nope")).toBeNull();
  });
  it("hash depends on the pepper and is stable", () => {
    expect(hashLicenceKey("DDSEO-ABCD-EFGH-JKMN", "p1")).toBe(hashLicenceKey("DDSEO-ABCD-EFGH-JKMN", "p1"));
    expect(hashLicenceKey("DDSEO-ABCD-EFGH-JKMN", "p1")).not.toBe(hashLicenceKey("DDSEO-ABCD-EFGH-JKMN", "p2"));
  });
});
describe("licence state", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const row = (o: Partial<Parameters<typeof licenceState>[0] & object> = {}) => ({ status: "redeemed" as const, suspended: false, redeemed_at: new Date("2026-12-01T00:00:00Z"), expires_at: new Date("2027-03-01T00:00:00Z"), ...o });
  it("active with days left; expired is read-only with a delete date; revoked/suspended/unused/none", () => {
    expect(licenceState(row(), now)).toMatchObject({ state: "active", daysLeft: 81 });
    const ex = licenceState(row({ expires_at: new Date("2026-12-09T00:00:00Z") }), now);
    expect(ex.state).toBe("expired");
    expect(ex.deleteAfter!.toISOString()).toBe("2027-01-08T00:00:00.000Z");
    expect(licenceState(row({ suspended: true }), now).state).toBe("suspended");
    expect(licenceState(row({ status: "revoked" }), now).state).toBe("revoked");
    expect(licenceState({ status: "unused", suspended: false, redeemed_at: null, expires_at: null }, now).state).toBe("unused");
    expect(licenceState(null, now).state).toBe("none");
  });
  it("reminders at day 75, day 88 and expiry", () => {
    const r = new Date("2026-01-01T00:00:00Z"), e = new Date("2026-04-01T00:00:00Z");
    expect(dueReminder(r, e, new Date("2026-02-01T00:00:00Z"))).toBeNull();
    expect(dueReminder(r, e, new Date("2026-03-17T00:00:00Z"))).toBe("day75");
    expect(dueReminder(r, e, new Date("2026-03-30T00:00:00Z"))).toBe("day88");
    expect(dueReminder(r, e, new Date("2026-04-02T00:00:00Z"))).toBe("expiry");
  });
});
