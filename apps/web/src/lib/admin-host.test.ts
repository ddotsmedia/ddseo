import { describe, it, expect } from "vitest";
import { adminGate } from "./admin-host";

const AH = "admin.ddotsseo.com";
describe("adminGate", () => {
  it("unset ADMIN_HOST allows everything (dev/test)", () => {
    expect(adminGate("/admin", "localhost:3010", undefined)).toEqual({ action: "allow" });
    expect(adminGate("/admin", "localhost:3010", "")).toEqual({ action: "allow" });
  });
  it("main host: admin paths are 404 (clean, /ar and legacy /en), others untouched", () => {
    for (const h of ["ddotsseo.com", "www.ddotsseo.com", "ddotsseo.com:443"]) {
      for (const p of ["/en/admin", "/ar/admin/users", "/admin", "/admin/audit"]) expect(adminGate(p, h, AH).action).toBe("notfound");
      expect(adminGate("/", h, AH).action).toBe("allow");
      expect(adminGate("/dashboard", h, AH).action).toBe("allow");
      expect(adminGate("/administrator", h, AH).action).toBe("allow");
    }
  });
  it("admin host: root goes to /admin (respects locale cookie)", () => {
    expect(adminGate("/", AH, AH)).toEqual({ action: "redirect", to: "/admin" });
    expect(adminGate("/", AH, AH, false, "ar")).toEqual({ action: "redirect", to: "/ar/admin" });
  });
  it("admin host: admin pages need a session, else its own sign-in; auth pages allowed; other pages go to admin", () => {
    expect(adminGate("/admin/users", AH, AH, true)).toEqual({ action: "allow" });
    expect(adminGate("/ar/admin", AH, AH, true)).toEqual({ action: "allow" });
    expect(adminGate("/admin", AH, AH, false)).toEqual({ action: "redirect", to: "/sign-in" });
    expect(adminGate("/ar/admin", AH, AH, false)).toEqual({ action: "redirect", to: "/ar/sign-in" });
    expect(adminGate("/ar/sign-in", AH, AH, false)).toEqual({ action: "allow" });
    expect(adminGate("/reset-password", AH, AH, false)).toEqual({ action: "allow" });
    expect(adminGate("/dashboard", AH, AH)).toEqual({ action: "redirect", to: "/admin" });
    expect(adminGate("/pricing", AH, AH)).toEqual({ action: "redirect", to: "/admin" });
  });
  it("admin host: legacy /en/admin keeps working (allowed here, the middleware then 301s it to /admin)", () => {
    expect(adminGate("/en/admin/users", AH, AH, true)).toEqual({ action: "allow" });
    expect(adminGate("/en/admin", AH, AH, false)).toEqual({ action: "redirect", to: "/sign-in" });
  });
  it("admin host: Settings (two-factor setup for a new admin) is reachable with a session, sign-in without; sub-pages still go to admin", () => {
    expect(adminGate("/dashboard/settings", AH, AH, true)).toEqual({ action: "allow" });
    expect(adminGate("/ar/dashboard/settings", AH, AH, true)).toEqual({ action: "allow" });
    expect(adminGate("/dashboard/settings", AH, AH, false)).toEqual({ action: "redirect", to: "/sign-in" });
    expect(adminGate("/dashboard/settings/x", AH, AH, true)).toEqual({ action: "redirect", to: "/admin" });
  });
  it("admin host: a signed-in session on /sign-in goes to /admin (both locales); signed-out keeps its sign-in page", () => {
    expect(adminGate("/sign-in", AH, AH, true)).toEqual({ action: "redirect", to: "/admin" });
    expect(adminGate("/ar/sign-in", AH, AH, true)).toEqual({ action: "redirect", to: "/ar/admin" });
    expect(adminGate("/sign-in", AH, AH, false)).toEqual({ action: "allow" });
    expect(adminGate("/sign-up", AH, AH, true)).toEqual({ action: "redirect", to: "/admin" });
  });
  it("host match is case/port-insensitive and uses first forwarded value", () => {
    expect(adminGate("/", "ADMIN.ddotsseo.com:443", AH).action).toBe("redirect");
    expect(adminGate("/admin", "evil.com, admin.ddotsseo.com", AH).action).toBe("notfound");
  });
});
