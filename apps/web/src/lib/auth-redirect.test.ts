import { describe, it, expect } from "vitest";
import { safeNext, signedInTarget, SIGNED_IN_REDIRECT_PAGES } from "./auth-redirect";

describe("signedInTarget", () => {
  it("English goes to /dashboard, Arabic to /ar/dashboard", () => {
    expect(signedInTarget("en", null)).toBe("/dashboard");
    expect(signedInTarget("ar", null)).toBe("/ar/dashboard");
  });
  it("keeps a safe ?next=", () => {
    expect(signedInTarget("en", "/accept-invite?token=abc")).toBe("/accept-invite?token=abc");
    expect(signedInTarget("ar", "/ar/dashboard/keywords")).toBe("/ar/dashboard/keywords");
  });
  it("refuses unsafe ?next= (protocol-relative, absolute, backslash, empty)", () => {
    for (const bad of ["//evil.test", "https://evil.test", "/\\evil.test", "dashboard", "", "/%0a//x"]) {
      expect(signedInTarget("en", bad)).toBe("/dashboard");
    }
  });
  it("safeNext returns null for missing input", () => {
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});

describe("SIGNED_IN_REDIRECT_PAGES", () => {
  it("matches the four auth pages, locale-less, with optional trailing slash", () => {
    for (const p of ["/sign-up", "/sign-in/", "/forgot-password", "/reset-password"]) expect(SIGNED_IN_REDIRECT_PAGES.test(p)).toBe(true);
    for (const p of ["/dashboard", "/accept-invite", "/sign-up/x"]) expect(SIGNED_IN_REDIRECT_PAGES.test(p)).toBe(false);
  });
});
