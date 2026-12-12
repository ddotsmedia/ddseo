import { describe, expect, it } from "vitest";
import { isDismissed, markDismissed, noticeState, noticeKey } from "./notice-state";

describe("noticeState: exactly one notice per plan state", () => {
  it("active trial wins over everything", () => {
    expect(noticeState({ tier: "free", trial: { state: "active" }, emailVerified: false })).toBe("trialActive");
  });
  it("ended trial on the free plan", () => {
    expect(noticeState({ tier: "free", trial: { state: "expired" }, emailVerified: false })).toBe("trialEnded");
  });
  it("unverified email on the free plan with no trial", () => {
    expect(noticeState({ tier: "free", trial: null, emailVerified: false })).toBe("emailUnverified");
  });
  it("no notice for a paid plan or a verified account", () => {
    expect(noticeState({ tier: "growth", emailVerified: false })).toBeNull();
    expect(noticeState({ tier: "free", emailVerified: true })).toBeNull();
  });
});

describe("dismissal", () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
  it("a dismissed notice stays hidden and is per state", () => {
    const store = mem();
    expect(isDismissed(store, "emailUnverified")).toBe(false);
    markDismissed(store, "emailUnverified");
    expect(isDismissed(store, "emailUnverified")).toBe(true);
    expect(isDismissed(store, "trialActive")).toBe(false);
    expect(noticeKey("trialEnded")).toBe("ddseo:notice:trialEnded");
  });
  it("blocked storage never throws", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(isDismissed(broken, "trialActive")).toBe(false);
    expect(() => markDismissed(broken, "trialActive")).not.toThrow();
    expect(isDismissed(null, "trialActive")).toBe(false);
  });
});
